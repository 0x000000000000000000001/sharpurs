-- | Expand module-local non-recursive aliases of proven canonical Int
-- | arithmetic and comparison operations at saturated binary calls.
-- |
-- | Declarations (including public exports and unsaturated references) stay
-- | intact. Source usage annotations are invalidated whenever any rewrite
-- | modifies the module.
module Sharpurs.IntAliases (expandModule) where

import Prelude

import Control.Alternative (guard)
import Data.Array as Array
import Data.Map (Map)
import Data.Map as Map
import Data.Maybe (Maybe(..), isJust)
import Data.Set (Set)
import Data.Set as Set
import Data.Tuple (Tuple(..))
import PureScript.Backend.Optimizer.CoreFn (Ann, Bind(..), Binding(..), CaseAlternative(..), CaseGuard(..), Expr(..), ExprType, Guard(..), Ident, Module(..), ModuleName, Prop(..), Qualified(..))
import PureScript.Backend.Optimizer.CoreFn as C
import PureScript.Backend.Optimizer.CoreFn.Usage (invalidateSourceUsage, invalidateSourceUsageModule)
import Sharpurs.Analysis.Source as Source
import Sharpurs.IntArithmetic as IntArithmetic
import Sharpurs.IntComparison as IntComparison

data AliasKind = Arithmetic | Comparison

type Alias =
  { kind :: AliasKind
  , expectedType :: ExprType
  , target :: Expr Ann
  }

type ChainCandidate =
  { targetName :: Ident
  , bindingAnn :: Ann
  , varAnn :: Ann
  }

type Rewritten a =
  { value :: a
  , changed :: Boolean
  }

arithmeticType :: ExprType
arithmeticType = C.Func [ C.Int, C.Int ] C.Int

comparisonType :: ExprType
comparisonType = C.Func [ C.Int, C.Int ] C.Boolean

expandModule :: Module Ann -> Module Ann
expandModule source@(Module mod) =
  let
    aliases = collectAliases mod
  in
    if Map.isEmpty aliases then source
    else
      let
        rewritten = rewriteArray (rewriteBind mod.name aliases) mod.decls
      in
        if rewritten.changed then
          invalidateSourceUsageModule (Module (mod { decls = rewritten.value }))
        else
          source

collectAliases
  :: forall r row
   . { name :: ModuleName
     , decls :: Array (Bind Ann)
     , foreign :: Map Ident r
     | row
     }
  -> Map Ident Alias
collectAliases mod =
  let
    allBindings = Array.concatMap Source.bindings mod.decls
    counts = Array.foldl
      (\acc binding -> Map.alter (case _ of
        Nothing -> Just 1
        Just count -> Just (count + 1)) binding.name acc)
      Map.empty
      allBindings
    eligible name = Map.lookup name counts == Just 1 && not (Map.member name mod.foreign)

    directEntries = Array.mapMaybe (directAlias eligible) mod.decls
    directAliases = Map.fromFoldable directEntries

    chainEntries = Array.mapMaybe (chainAlias mod.name eligible directAliases) mod.decls
    chainMap = Map.fromFoldable chainEntries

    resolve :: Set Ident -> Ident -> Maybe Alias
    resolve visited name = case Map.lookup name directAliases of
      Just alias -> Just alias
      Nothing ->
        if Set.member name visited then Nothing
        else do
          candidate <- Map.lookup name chainMap
          alias <- resolve (Set.insert name visited) candidate.targetName
          guard (Source.hasType alias.expectedType candidate.bindingAnn)
          guard (Source.hasType alias.expectedType candidate.varAnn)
          pure alias

    resolvedChains = Array.mapMaybe
      (\(Tuple name _) -> Tuple name <$> resolve Set.empty name)
      chainEntries
  in
    Map.union directAliases (Map.fromFoldable resolvedChains)

directAlias :: (Ident -> Boolean) -> Bind Ann -> Maybe (Tuple Ident Alias)
directAlias eligible = case _ of
  NonRec (Binding bindingAnn name expr) | eligible name ->
    if isJust (IntArithmetic.fromFunction expr) && Source.hasType arithmeticType bindingAnn then
      Just (Tuple name { kind: Arithmetic, expectedType: arithmeticType, target: map invalidateSourceUsage expr })
    else if isJust (IntComparison.fromFunction expr) && Source.hasType comparisonType bindingAnn then
      Just (Tuple name { kind: Comparison, expectedType: comparisonType, target: map invalidateSourceUsage expr })
    else
      Nothing
  _ -> Nothing

chainAlias :: ModuleName -> (Ident -> Boolean) -> Map Ident Alias -> Bind Ann -> Maybe (Tuple Ident ChainCandidate)
chainAlias currentModule eligible directAliases = case _ of
  NonRec (Binding bindingAnn name (ExprVar varAnn (Qualified (Just owner) targetName)))
    | eligible name && owner == currentModule && not (Map.member name directAliases) ->
        Just (Tuple name { targetName, bindingAnn, varAnn })
  _ -> Nothing

rewriteBind :: ModuleName -> Map Ident Alias -> Bind Ann -> Rewritten (Bind Ann)
rewriteBind currentModule aliases = case _ of
  NonRec binding -> mapRewritten NonRec (rewriteBinding currentModule aliases binding)
  Rec bindings -> mapRewritten Rec (rewriteArray (rewriteBinding currentModule aliases) bindings)

rewriteBinding :: ModuleName -> Map Ident Alias -> Binding Ann -> Rewritten (Binding Ann)
rewriteBinding currentModule aliases (Binding ann name expr) =
  mapRewritten (Binding ann name) (rewriteExpr currentModule aliases expr)

rewriteExpr :: ModuleName -> Map Ident Alias -> Expr Ann -> Rewritten (Expr Ann)
rewriteExpr currentModule aliases = go
  where
  go = case _ of
    ExprApp resultAnn (ExprApp partialAnn fn@(ExprVar varAnn qualified) left) right ->
      let
        left' = go left
        right' = go right
      in
        case expandCall resultAnn partialAnn varAnn qualified left'.value right'.value of
          Just expanded -> { value: expanded, changed: true }
          Nothing ->
            { value: ExprApp resultAnn (ExprApp partialAnn fn left'.value) right'.value
            , changed: left'.changed || right'.changed
            }
    ExprApp ann fn arg ->
      let
        fn' = go fn
        arg' = go arg
      in { value: ExprApp ann fn'.value arg'.value, changed: fn'.changed || arg'.changed }
    ExprLit ann literal ->
      let
        rewritten = rewriteLiteral go literal
      in { value: ExprLit ann rewritten.value, changed: rewritten.changed }
    ExprAccessor ann target prop ->
      mapRewritten (\target' -> ExprAccessor ann target' prop) (go target)
    ExprUpdate ann target props ->
      let
        target' = go target
        props' = rewriteArray (\(Prop key value) -> mapRewritten (Prop key) (go value)) props
      in { value: ExprUpdate ann target'.value props'.value, changed: target'.changed || props'.changed }
    ExprAbs ann name body ->
      mapRewritten (ExprAbs ann name) (go body)
    ExprCase ann targets alternatives ->
      let
        targets' = rewriteArray go targets
        alternatives' = rewriteArray rewriteAlternative alternatives
      in { value: ExprCase ann targets'.value alternatives'.value, changed: targets'.changed || alternatives'.changed }
    ExprLet ann groups body ->
      let
        groups' = rewriteArray (rewriteBind currentModule aliases) groups
        body' = go body
      in { value: ExprLet ann groups'.value body'.value, changed: groups'.changed || body'.changed }
    ExprTypeApp ann inner arg ->
      mapRewritten (\inner' -> ExprTypeApp ann inner' arg) (go inner)
    other -> { value: other, changed: false }

  expandCall resultAnn partialAnn varAnn qualified left right = case qualified of
    Qualified (Just owner) name | owner == currentModule -> do
      alias <- Map.lookup name aliases
      guard (Source.hasType alias.expectedType varAnn)
      let candidate = ExprApp resultAnn (ExprApp partialAnn alias.target left) right
      guard case alias.kind of
        Arithmetic -> isJust (IntArithmetic.fromExpr candidate)
        Comparison -> isJust (IntComparison.fromExpr candidate)
      pure candidate
    _ -> Nothing

  rewriteAlternative (CaseAlternative binders guard') = case guard' of
    Unconditional body ->
      mapRewritten (CaseAlternative binders <<< Unconditional) (go body)
    Guarded guards ->
      mapRewritten (CaseAlternative binders <<< Guarded) (rewriteArray rewriteGuard guards)

  rewriteGuard (Guard condition body) =
    let
      condition' = go condition
      body' = go body
    in { value: Guard condition'.value body'.value, changed: condition'.changed || body'.changed }

rewriteLiteral :: (Expr Ann -> Rewritten (Expr Ann)) -> C.Literal (Expr Ann) -> Rewritten (C.Literal (Expr Ann))
rewriteLiteral step = case _ of
  C.LitArray items -> mapRewritten C.LitArray (rewriteArray step items)
  C.LitRecord props ->
    mapRewritten C.LitRecord (rewriteArray (\(Prop key value) -> mapRewritten (Prop key) (step value)) props)
  other -> { value: other, changed: false }

rewriteArray :: forall a. (a -> Rewritten a) -> Array a -> Rewritten (Array a)
rewriteArray step items =
  Array.foldl
    (\acc item ->
      let next = step item
      in { value: Array.snoc acc.value next.value, changed: acc.changed || next.changed })
    { value: [], changed: false }
    items

mapRewritten :: forall a b. (a -> b) -> Rewritten a -> Rewritten b
mapRewritten f item = { value: f item.value, changed: item.changed }
