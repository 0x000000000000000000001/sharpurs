-- | Recognize identity/delay and force implementations using source references
-- | and optimized bodies together. A matching function type alone is not proof.
module Sharpurs.ThunkKernel.Helpers (select, reference) where

import Prelude

import Control.Alternative (guard)
import Data.Array as Array
import Data.Array.NonEmpty as NEA
import Data.Foldable (all)
import Data.Map (Map)
import Data.Map as Map
import Data.Maybe (Maybe(..))
import Data.Traversable (traverse)
import Data.Tuple (Tuple(..))
import PureScript.Backend.Optimizer.Convert (BackendModule)
import PureScript.Backend.Optimizer.CoreFn (Ann, Ident, ModuleName, Qualified(..))
import PureScript.Backend.Optimizer.CoreFn as C
import PureScript.Backend.Optimizer.Semantics (NeutralExpr(..))
import PureScript.Backend.Optimizer.Syntax as S
import Sharpurs.Analysis.Source as Source
import Sharpurs.ThunkKernel.Analysis (Helper(..), helperType, helperShape, helperResult, unitReference, peel)
import Sharpurs.ThunkKernel.Analysis as Analysis

-- Only previously recognized helpers can support an alias or a source reference.
select :: ModuleName -> Array (Source.SourceBinding Ann) -> BackendModule -> Map (Qualified Ident) Helper
select current bindings backend = Array.foldl (\known binding ->
  let
    kindMb = do
      guard (binding.singleton && not binding.recursive)
      expr <- Analysis.lookupExpression binding.name backend
      sourceType <- Source.annotation binding.expr
      optimizedType <- Analysis.annotation expr
      let direct kind = helperShape kind sourceType && helperShape kind optimizedType && body kind expr && source kind binding.expr
          allowed name = case name of
            Qualified Nothing _ -> true
            _ -> unitReference name || Map.member name known
      guard (all allowed (Source.references binding.expr))
      let
        alias kind = do
          result <- helperResult kind sourceType
          name <- referenceAt kind result binding.expr
          guard (Map.lookup name known == Just kind)
          guard (helperShape kind optimizedType)
          -- Inlining a transparent newtype/force alias can leave either its
          -- reference or its proven implementation in the optimized tree.
          guard (body kind expr || aliasReference kind name expr)
          pure kind
      kind <- if direct Identity then Just Identity else if direct Force then Just Force else
        case alias Identity of
          Just kind -> Just kind
          Nothing -> alias Force
      pure kind
  in case kindMb of
    Just kind -> Map.insert (Qualified (Just current) binding.name) kind known
    Nothing -> known) Map.empty bindings

aliasReference :: Helper -> Qualified Ident -> NeutralExpr -> Boolean
aliasReference kind name expr =
  let
    res = do
      ty <- Analysis.annotation expr
      result <- helperResult kind ty
      let
        unquantified = case expr of
          NeutralExpr (S.Typed (C.ForAll _ _) inner) -> inner
          _ -> expr
      target <- peel (helperType kind result) unquantified
      case target of
        NeutralExpr (S.Var qualified) -> guard (qualified == name)
        _ -> Nothing
  in case res of
    Just _ -> true
    Nothing -> false

body :: Helper -> NeutralExpr -> Boolean
body kind expr =
  let
    res = do
      ty <- Analysis.annotation expr
      result <- helperResult kind ty
      let callback = C.Func [ C.Unit ] result
          returned = if kind == Identity then callback else result
          unquantified = case expr of
            NeutralExpr (S.Typed (C.ForAll _ _) inner) -> inner
            _ -> expr
      fn <- peel (helperType kind result) unquantified
      case fn of
        NeutralExpr (S.Abs parameters expression) -> case NEA.toArray parameters of
          [ Tuple _ parameter ] -> do
            returnedBody <- peel returned expression
            case kind, returnedBody of
              Identity, NeutralExpr (S.Local _ level) -> guard (level == parameter)
              Force, NeutralExpr (S.App target args) -> do
                targetBody <- peel callback target
                arguments <- traverse (peel C.Unit) (NEA.toArray args)
                case targetBody, arguments of
                  NeutralExpr (S.Local _ level), [ NeutralExpr (S.Var name) ] -> guard (level == parameter && unitReference name)
                  _, _ -> Nothing
              _, _ -> Nothing
          _ -> Nothing
        _ -> Nothing
  in case res of
    Just _ -> true
    Nothing -> false

source :: Helper -> C.Expr Ann -> Boolean
source kind expr =
  let
    res = do
      ty <- Source.annotation expr
      result <- helperResult kind ty
      case expr of
        C.ExprAbs (C.Ann ann) parameter expression -> do
          let returned = if kind == Identity then C.Func [ C.Unit ] result else result
              -- The erased newtype identity alone may lack its body's annotation.
              newtypeIdentity = kind == Identity && ann.meta == Just C.IsNewtype && case expression of
                C.ExprVar _ (Qualified Nothing name) -> name == parameter && Source.annotation expression == Nothing
                _ -> false
          guard (Source.annotation expression == Just returned || newtypeIdentity)
        _ -> Nothing
  in case res of
    Just _ -> true
    Nothing -> false

-- Only this helper boundary accepts explicit TypeApp Int; an arbitrary type
-- application never authorizes a native worker or callback invocation.
reference :: Helper -> C.Expr Ann -> Maybe (Qualified Ident)
reference kind = referenceAt kind C.Int

-- Alias declarations also instantiate helpers at their own quantified variable.
-- Only the single explicit argument is substituted; arbitrary TypeApp chains,
-- missing annotations and incompatible helper signatures remain unsupported.
referenceAt :: Helper -> C.ExprType -> C.Expr Ann -> Maybe (Qualified Ident)
referenceAt kind result = case _ of
  expr@(C.ExprVar _ name) -> do
    guard (Source.annotation expr == Just (helperType kind result)
      || case result of
        C.TypeVar _ -> Source.hasPolymorphicType (helperType kind) (C.exprAnn expr)
        _ -> false)
    pure name
  expr@(C.ExprTypeApp _ (C.ExprVar genericAnn name) argument) -> do
    guard (argument == result)
    guard (Source.annotation expr == Just (helperType kind result))
    guard (Source.hasPolymorphicType (helperType kind) genericAnn)
    pure name
  _ -> Nothing
