-- | The backend's complete command-line contract. Receives user arguments only;
-- | the shell/Spago owns tokenization, so values are never split on whitespace.
module Sharpurs.CLI
  ( Config
  , Command(..)
  , parse
  , help
  ) where

import Prelude

import Data.Array as Array
import Data.Either (Either(..))
import Data.List (List(..))
import Data.List as List
import Data.Maybe (Maybe(..), fromMaybe, isJust)
import Data.String as String
import Data.String.CodeUnits as CodeUnits
import Data.String.Pattern (Pattern(..))

type Config =
  { mainModule :: String
  , outputDirectory :: String
  , ffiDirectory :: Maybe String
  , spagoMode :: Boolean
  , spagoTest :: Boolean
  , spagoPackage :: Maybe String
  , sources :: Array String
  , fromCorefn :: Boolean
  , emitTcorefn :: Boolean
  , forceBuild :: Boolean
  , strictWarnings :: Boolean
  , jsonErrors :: Boolean
  , censorCodes :: Array String
  }

data Command = Compile Config | ShowHelp

data Option
  = MainModule
  | OutputDirectory
  | FfiDirectory
  | SpagoPackage
  | Sources
  | CensorCodes

type Options =
  { mainModule :: Maybe String
  , outputDirectory :: Maybe String
  , ffiDirectory :: Maybe String
  , spagoMode :: Boolean
  , spagoTest :: Boolean
  , spagoPackage :: Maybe String
  , sources :: Array String
  , fromCorefn :: Boolean
  , emitTcorefn :: Boolean
  , forceBuild :: Boolean
  , strictWarnings :: Boolean
  , jsonErrors :: Boolean
  , censorCodes :: Array String
  , helpRequested :: Boolean
  }

defaultOptions :: Options
defaultOptions =
  { mainModule: Nothing
  , outputDirectory: Nothing
  , ffiDirectory: Nothing
  , spagoMode: false
  , spagoTest: false
  , spagoPackage: Nothing
  , sources: []
  , fromCorefn: false
  , emitTcorefn: false
  , forceBuild: false
  , strictWarnings: false
  , jsonErrors: false
  , censorCodes: []
  , helpRequested: false
  }

parse :: Array String -> Either String Command
parse arguments = do
  options <- consume defaultOptions (List.fromFoldable arguments)
  pure if options.helpRequested then ShowHelp
  else Compile
    { mainModule: fromMaybe "Main" options.mainModule
    , outputDirectory: fromMaybe "output" options.outputDirectory
    , ffiDirectory: options.ffiDirectory
    , spagoMode: options.spagoMode
    , spagoTest: options.spagoTest
    , spagoPackage: options.spagoPackage
    , sources: options.sources
    , fromCorefn: options.fromCorefn
    , emitTcorefn: options.emitTcorefn
    , forceBuild: options.forceBuild
    , strictWarnings: options.strictWarnings
    , jsonErrors: options.jsonErrors
    , censorCodes: options.censorCodes
    }

consume :: Options -> List String -> Either String Options
consume options = case _ of
  Nil -> Right options
  Cons "--" Nil -> Right options
  Cons "--" (Cons argument _) -> Left ("Unexpected positional argument: " <> show argument)
  Cons argument rest ->
    let { name, value } = splitOption argument
    in
      case recognizeFlag name of
        Just update -> case value of
          Nothing -> consume (update options) rest
          Just _ -> Left ("Option " <> name <> " does not take a value.")
        Nothing -> do
          option <- recognize name
          case value, rest of
            Just supplied, _ -> withValue option supplied rest
            Nothing, Cons supplied remaining | not (hasLeadingDash supplied) ->
              withValue option supplied remaining
            _, _ -> Left ("Missing value for " <> optionName option <> ".")
    where
    withValue option value remaining = do
      next <- recordOption option value options
      consume next remaining

recognizeFlag :: String -> Maybe (Options -> Options)
recognizeFlag = case _ of
  "--help" -> Just (\o -> o { helpRequested = true })
  "-h" -> Just (\o -> o { helpRequested = true })
  "--spago" -> Just (\o -> o { spagoMode = true })
  "--spago-test" -> Just (\o -> o { spagoMode = true, spagoTest = true })
  "--from-corefn" -> Just (\o -> o { fromCorefn = true })
  "--emit-tcorefn" -> Just (\o -> o { emitTcorefn = true })
  "--force" -> Just (\o -> o { forceBuild = true })
  "--strict" -> Just (\o -> o { strictWarnings = true })
  "--json-errors" -> Just (\o -> o { jsonErrors = true })
  _ -> Nothing

-- Split only the first '=', keeping every character of the supplied value.
splitOption :: String -> { name :: String, value :: Maybe String }
splitOption argument = case String.indexOf (Pattern "=") argument of
  Nothing -> { name: argument, value: Nothing }
  Just index -> { name: CodeUnits.take index argument, value: Just (CodeUnits.drop (index + 1) argument) }

recognize :: String -> Either String Option
recognize = case _ of
  "--main" -> Right MainModule
  "--output" -> Right OutputDirectory
  "--ffi" -> Right FfiDirectory
  "--spago-package" -> Right SpagoPackage
  "--sources" -> Right Sources
  "--censor-codes" -> Right CensorCodes
  name
    | Array.elem name [ "--bundle", "--rewrite-limit", "--autoload-path" ] ->
        Left ("Option " <> name <> " is not supported by Sharpurs; it was previously ignored.")
    | hasLeadingDash name -> Left ("Unknown option: " <> show name)
    | otherwise -> Left ("Unexpected positional argument: " <> show name)

hasLeadingDash :: String -> Boolean
hasLeadingDash = isJust <<< String.stripPrefix (Pattern "-")

recordOption :: Option -> String -> Options -> Either String Options
recordOption option value options
  | value == "" = Left ("Empty value for " <> optionName option <> ".")
  | otherwise = case option of
      MainModule | isJust options.mainModule -> duplicate
      MainModule -> Right (options { mainModule = Just value })
      OutputDirectory | isJust options.outputDirectory -> duplicate
      OutputDirectory -> Right (options { outputDirectory = Just value })
      FfiDirectory | isJust options.ffiDirectory -> duplicate
      FfiDirectory -> Right (options { ffiDirectory = Just value })
      SpagoPackage | isJust options.spagoPackage -> duplicate
      SpagoPackage -> Right (options { spagoPackage = Just value })
      Sources -> Right (options { sources = Array.snoc options.sources value })
      CensorCodes ->
        let codes = Array.filter (_ /= "") (map String.trim (String.split (Pattern ",") value))
        in Right (options { censorCodes = options.censorCodes <> codes })
  where
  duplicate = Left ("Option " <> optionName option <> " may only be specified once.")

optionName :: Option -> String
optionName = case _ of
  MainModule -> "--main"
  OutputDirectory -> "--output"
  FfiDirectory -> "--ffi"
  SpagoPackage -> "--spago-package"
  Sources -> "--sources"
  CensorCodes -> "--censor-codes"

help :: String
help = """Usage: sharpurs [--main MODULE] [--output DIRECTORY] [--ffi DIRECTORY] [options]
       sharpurs --help

Compile PureScript directly from .purs sources (via embedded mu) or typed
CoreFn from <output>/ into <output>/Main/Program.fsproj.

Options:
  --main MODULE         Module whose main is called (default: Main).
  --output DIRECTORY    Build and cache directory (default: output).
  --ffi DIRECTORY       Additional native FFI search directory.
  --spago               Compile Spago project directly via embedded mu.
  --spago-test          Include test/**/*.purs when compiling a Spago project.
  --spago-package NAME  Select a workspace package from spago.lock.
  --sources GLOB        Compile explicit .purs file(s)/glob via mu (repeatable).
  --from-corefn         Read pre-generated TAST corefn.json files from --output.
  --emit-tcorefn        Also emit corefn.json files when compiling via mu.
  --force               Bypass .mu-cache and recompile all modules.
  --strict              Fail on compiler warnings.
  --censor-codes CSV    Comma-separated warning codes to silence.
  --json-errors         Emit diagnostics as JSON.
  -h, --help            Print this help without reading or writing project files.

Valued options also accept --name=value and may be specified only once.
Quote values containing spaces; each option/value must be a separate argument.
There are no positional arguments. Invalid arguments exit with code 2.
"""
