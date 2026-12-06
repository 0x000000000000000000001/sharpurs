module NativeApply where

data Choice = Empty | Chosen Int
data Pair = Pair Int Int

decode :: Choice -> Int
decode Empty = 0
decode (Chosen value) = value

first :: Pair -> Int
first (Pair value _) = value

choose :: Choice -> Choice -> Int
choose choice _ = decode choice

identityChoice :: Choice -> Choice
identityChoice choice = choice

answer :: Int
answer = choose (Chosen 42) (Chosen 7)

pairAnswer :: Int
pairAnswer = first (Pair 13 14)

nestedAnswer :: Int
nestedAnswer = decode (identityChoice (Chosen 9))
