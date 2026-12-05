module Recursion.Imported where

walk :: forall a. a -> a
walk value = value

walkMono :: Int -> Int
walkMono value = value
