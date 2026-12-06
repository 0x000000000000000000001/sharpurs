// Object-ABI dependencies for standalone generated-module fixtures. The TAST
// compiler can lift canonical dictionary applications into retained CSE aliases.
// Keep real dispatch through the supplied dictionary, including partial calls.
let sharpurs_test_int_binary operation : obj =
    box (fun (x: obj) -> box (fun (y: obj) -> box (operation (unbox<int> x) (unbox<int> y))))

let Data_Semiring_semiringInt : obj =
    box (Map.ofList ["add", sharpurs_test_int_binary (+)])
let Data_Semiring_add : obj =
    box (fun (dictionary: obj) -> Map.find "add" (unbox<Map<string, obj>> dictionary))

let Data_Ring_ringInt : obj =
    box (Map.ofList ["sub", sharpurs_test_int_binary (-); "Semiring0", box (fun (_: obj) -> Data_Semiring_semiringInt)])
let Data_Ring_sub : obj =
    box (fun (dictionary: obj) -> Map.find "sub" (unbox<Map<string, obj>> dictionary))

let Data_Ord_ordInt : obj =
    box (Map.ofList ["compare", sharpurs_test_int_binary compare])
let sharpurs_test_int_relation predicate : obj =
    box (fun (dictionary: obj) -> box (fun (x: obj) -> box (fun (y: obj) ->
        let comparison = Map.find "compare" (unbox<Map<string, obj>> dictionary)
        box (predicate (unbox<int> (sharpurs_apply (sharpurs_apply comparison x) y))))))
let Data_Ord_lessThan = sharpurs_test_int_relation (fun ordering -> ordering < 0)
let Data_Ord_greaterThan = sharpurs_test_int_relation (fun ordering -> ordering > 0)
