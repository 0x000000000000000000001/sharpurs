// Positive and negative regressions for Sharpurs.IntAliases:
// canonical Int arithmetic/comparison alias expansion, annotation validation,
// public/unsaturated preservation, sourceUsage invalidation, and NativeMutableModule integration.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { clone, annotation, annotatedType, sourceBinding, sourceBindings, sourceLambdas, sourceApplication,
  sourceTypeApp, sourceVariable, findNodes } from "./support/ast.mjs";
import { compileFixtures, copyFixtures, packageSource, runFsharp, withFixtureDirectory } from "./support/fixtures.mjs";
import { readCoreFn, readPreparedCoreFn } from "./support/corefn.mjs";
import { helpers as preludeFs } from "../output/Sharpurs.Runtime/index.js";
import * as C from "../output/PureScript.Backend.Optimizer.CoreFn/index.js";
import * as Usage from "../output/PureScript.Backend.Optimizer.CoreFn.Usage/index.js";
import { Just, Nothing } from "../output/Data.Maybe/index.js";
import { Right } from "../output/Data.Either/index.js";
import * as Map from "../output/Data.Map.Internal/index.js";
import { expandModule } from "../output/Sharpurs.IntAliases/index.js";
import * as IntArithmetic from "../output/Sharpurs.IntArithmetic/index.js";
import * as IntComparison from "../output/Sharpurs.IntComparison/index.js";
import * as NativeMutable from "../output/Sharpurs.Native.MutableModule/index.js";
import { translateModule } from "../output/Sharpurs.CodeGen/index.js";
import { printModule } from "../output/Sharpurs.Printer/index.js";

const backend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const transcript = [];
let checks = 0;
const yes = (condition, label) => { assert.ok(condition, label); checks++; };

const arithSelections = tree => findNodes(tree, node => node instanceof C.ExprApp && IntArithmetic.fromExpr(node) instanceof Just);
const cmpSelections = tree => findNodes(tree, node => node instanceof C.ExprApp && IntComparison.fromExpr(node) instanceof Just);
const allSelections = tree => [...arithSelections(tree), ...cmpSelections(tree)];

function makeAnn(type, sourceUsage = Nothing.value) {
  return { span: C.emptySpan, meta: Nothing.value, type: type ? new Just(type) : Nothing.value, sourceUsage };
}

function liftToCseAlias(core, targetBindingName, aliasName, { exportAlias = false } = {}) {
  const mutated = clone(core);
  const binding = sourceBinding(mutated, targetBindingName).node;
  const calls = allSelections(binding);
  assert.ok(calls.length >= 1, `${targetBindingName}: expected canonical Int call`);
  const call = sourceApplication(calls[0], 3, `${targetBindingName} call`);
  const dictApp = call.nodes[0].node;
  const dictType = annotation(dictApp).type.value0;
  const aliasDecl = new C.NonRec(new C.Binding(makeAnn(dictType), aliasName, clone(dictApp)));
  mutated.decls.unshift(aliasDecl);
  if (exportAlias) mutated.exports.push(aliasName);
  call.nodes[1].fn = new C.ExprVar(makeAnn(dictType), new C.Qualified(new Just(mutated.name), aliasName));
  return mutated;
}

await withFixtureDirectory("sharpurs-int-aliases-", { transcript }, async directory => {
  const prelude = await packageSource(backend, "prelude");
  await copyFixtures(join(backend, "tests/fixtures/int-arithmetic"), directory, ["IntArithmetic.purs", "IntArithmetic.js"]);
  await writeFile(join(directory, "IntCompare.purs"), await readFile(join(backend, "tests/fixtures/IntCompare.purs")));
  await writeFile(join(directory, "IntCompare.js"), "export const track = _ => value => value;\n");
  compileFixtures(directory, [
    join(directory, "IntArithmetic.purs"),
    join(directory, "IntCompare.purs"),
    join(prelude, "**/*.purs"),
  ], { transcript });
  const modules = await readCoreFn(directory);
  const rawArithmetic = modules.get("IntArithmetic");
  const rawComparison = modules.get("IntCompare");
  assert.ok(rawArithmetic && rawComparison, "real fork-Purs fixtures parsed");

  // The fork already lifts canonical dictionary applications into aliases.
  // Check that real input before constructing further synthetic mutations.
  const arithCore = expandModule(rawArithmetic);
  const cmpCore = expandModule(rawComparison);
  for (const [raw, prepared, bindingName, selector] of [
    [rawArithmetic, arithCore, "addInt", arithSelections],
    [rawArithmetic, arithCore, "subInt", arithSelections],
    [rawComparison, cmpCore, "less", cmpSelections],
    [rawComparison, cmpCore, "greater", cmpSelections],
  ]) {
    const body = sourceLambdas(sourceBinding(raw, bindingName).expression, 2, bindingName).body;
    const alias = sourceVariable(sourceApplication(body, 2, `${bindingName} real alias call`).head);
    yes(alias.owner instanceof Just && alias.owner.value0 === raw.name,
      `${bindingName}: real fork emits a module-local alias call`);
    const originalAlias = sourceBinding(raw, alias.name);
    yes(selector(sourceBinding(raw, bindingName).node).length === 0,
      `${bindingName}: real alias hides the canonical operation`);
    yes(selector(sourceBinding(prepared, bindingName).node).length === 1,
      `${bindingName}: real fork alias expands to one native operation`);
    assert.deepEqual(sourceBinding(prepared, alias.name).expression, originalAlias.expression,
      `${bindingName}: real alias declaration remains available`); checks++;
  }

  // 1. Canonical arithmetic aliases (add, sub) and comparison aliases (less, greater).
  for (const [label, core, bindingName, aliasName, selector] of [
    ["add", arithCore, "addInt", "$cse_add", arithSelections],
    ["sub", arithCore, "subInt", "$cse_sub", arithSelections],
    ["less", cmpCore, "less", "$cse_lt", cmpSelections],
    ["greater", cmpCore, "greater", "$cse_gt", cmpSelections],
  ]) {
    const aliased = liftToCseAlias(core, bindingName, aliasName, { exportAlias: true });
    // Attach a synthetic sourceUsage on an untouched lambda to verify invalidation on rewrite.
    const usageMarker = new Just({
      bindingUsage: new Just({ binding: { moduleName: aliased.name, bindingId: 777 }, hasEscapingUseContext: new Just(false), maxUses: new Just(1) }),
      variableUse: Nothing.value,
    });
    const fnLambda = sourceBinding(aliased, bindingName).expression;
    annotation(fnLambda).sourceUsage = usageMarker;
    yes(Usage.validateSourceUsageModule(aliased) instanceof Right, `${label}: source usage marker is valid before rewriting`);

    yes(selector(sourceBinding(aliased, bindingName).node).length === 0, `${label}: raw alias hides operation before pass`);
    const expanded = expandModule(aliased);
    yes(selector(sourceBinding(expanded, bindingName).node).length === 1, `${label}: canonical alias expanded`);
    yes(sourceBindings(expanded).some(b => b.name === aliasName), `${label}: public alias declaration preserved`);
    yes(annotation(sourceBinding(expanded, bindingName).expression).sourceUsage instanceof Nothing,
      `${label}: sourceUsage invalidated after rewrite`);
    yes(Usage.validateSourceUsageModule(expanded) instanceof Right, `${label}: invalidated module passes usage validation`);

    // Generated F# uses native unbox<int> and retains public alias declaration.
    const generated = printModule(translateModule(Map.empty)(expanded));
    const prefix = expanded.name;
    yes(generated.includes(`let ${prefix}_${aliasName.replace("$", "usd_")} `), `${label}: emitted public alias declaration`);
    const decls = generated.split("\n\n");
    const targetDecl = decls.find(d => d.startsWith(`let ${prefix}_${bindingName}_direct `))
      ?? decls.find(d => d.startsWith(`let ${prefix}_${bindingName} `));
    yes(targetDecl && !/sharpurs_apply/.test(targetDecl), `${label}: expanded call lowers without sharpurs_apply`);
  }

  // 2. Chained aliases (alias2 = alias1 = add semiringInt) and nested saturated calls.
  {
    const aliased = liftToCseAlias(arithCore, "addInt", "$cse_0");
    const fnType = annotation(sourceBinding(aliased, "$cse_0").node).type.value0;
    aliased.decls.splice(1, 0, new C.NonRec(new C.Binding(
      makeAnn(fnType),
      "publicAddAlias",
      new C.ExprVar(makeAnn(fnType), new C.Qualified(new Just(aliased.name), "$cse_0")),
    )));
    aliased.exports.push("publicAddAlias");
    const addCall = sourceApplication(sourceBinding(aliased, "addInt").expression.value2.value2, 2, "addInt call");
    // Point addInt to publicAddAlias and nest ($cse_0 x 1) as left operand.
    addCall.nodes[0].fn = new C.ExprVar(makeAnn(fnType), new C.Qualified(new Just(aliased.name), "publicAddAlias"));
    const xVar = clone(addCall.args[0]);
    const oneLit = new C.ExprLit(makeAnn(C.Int.value), new C.LitInt(1));
    const inner = new C.ExprApp(
      makeAnn(C.Int.value),
      new C.ExprApp(
        makeAnn(new C.Func([C.Int.value], C.Int.value)),
        new C.ExprVar(makeAnn(fnType), new C.Qualified(new Just(aliased.name), "$cse_0")),
        xVar,
      ),
      oneLit,
    );
    addCall.nodes[0].argument = inner;

    yes(arithSelections(sourceBinding(aliased, "addInt").node).length === 0, "chained+nested: zero direct hits before pass");
    const expanded = expandModule(aliased);
    yes(arithSelections(sourceBinding(expanded, "addInt").node).length === 2, "chained+nested: both inner and outer expanded");
    yes(sourceBindings(expanded).some(b => b.name === "publicAddAlias"), "chained: public alias preserved");
  }

  // 3. Unsaturated / higher-order use of an alias stays intact (CSE preserved, no unnecessary rewrite).
  {
    const untouched = clone(arithCore);
    const addCall = sourceApplication(arithSelections(sourceBinding(untouched, "addInt").node)[0], 3, "add call");
    const dictApp = clone(addCall.nodes[0].node);
    const fnType = annotation(dictApp).type.value0;
    const usageMarker = new Just({
      bindingUsage: new Just({ binding: { moduleName: untouched.name, bindingId: 888 }, hasEscapingUseContext: new Just(false), maxUses: new Just(1) }),
      variableUse: Nothing.value,
    });
    annotation(sourceBinding(untouched, "addInt").expression).sourceUsage = usageMarker;
    untouched.decls.unshift(new C.NonRec(new C.Binding(makeAnn(fnType), "$cse_ho", dictApp)));
    untouched.decls.push(new C.NonRec(new C.Binding(
      makeAnn(new C.Func([C.Int.value], C.Int.value)),
      "partialViaAlias",
      new C.ExprApp(
        makeAnn(new C.Func([C.Int.value], C.Int.value)),
        new C.ExprVar(makeAnn(fnType), new C.Qualified(new Just(untouched.name), "$cse_ho")),
        new C.ExprLit(makeAnn(C.Int.value), new C.LitInt(5)),
      ),
    )));
    const expanded = expandModule(untouched);
    const partialBody = sourceBinding(expanded, "partialViaAlias").expression;
    yes(partialBody.value1 instanceof C.ExprVar && partialBody.value1.value1.value1 === "$cse_ho",
      "unsaturated alias reference stays unexpanded");
    yes(annotation(sourceBinding(expanded, "addInt").expression).sourceUsage instanceof Just,
      "no rewrite leaves sourceUsage untouched");
  }

  // 4. Negative cases: custom/opaque dicts, missing/contradictory annotations, wrong qualification, Rec/cycles/duplicates/foreign.
  const baseAliased = liftToCseAlias(arithCore, "addInt", "$cse_add");
  const baseCmpAliased = liftToCseAlias(cmpCore, "less", "$cse_lt");

  const reject = (label, base, bindingName, selector, mutate) => {
    const mutated = clone(base);
    mutate(mutated);
    const expanded = expandModule(mutated);
    yes(selector(sourceBinding(expanded, bindingName).node).length === 0, `reject: ${label}`);
  };

  reject("custom Int Semiring dictionary", baseAliased, "addInt", arithSelections, m => {
    const rhs = sourceBinding(m, "$cse_add").expression;
    sourceVariable(rhs.value2).name = "customSemiringInt";
  });
  reject("wrong dictionary owner", baseAliased, "addInt", arithSelections, m => {
    const rhs = sourceBinding(m, "$cse_add").expression;
    sourceVariable(rhs.value2).owner = new Just("Other.Semiring");
  });
  reject("local dictionary", baseAliased, "addInt", arithSelections, m => {
    const rhs = sourceBinding(m, "$cse_add").expression;
    sourceVariable(rhs.value2).owner = Nothing.value;
  });
  reject("opaque function alias (foreign)", baseAliased, "addInt", arithSelections, m => {
    const b = sourceBinding(m, "$cse_add");
    b.expression = new C.ExprVar(clone(annotation(b.expression)), new C.Qualified(new Just(m.name), "track"));
  });
  reject("unsupported operation (mul)", baseAliased, "addInt", arithSelections, m => {
    const rhs = sourceBinding(m, "$cse_add").expression;
    sourceVariable(sourceTypeApp(rhs.value1).expression).name = "mul";
  });
  reject("custom Ord dictionary", baseCmpAliased, "less", cmpSelections, m => {
    const rhs = sourceBinding(m, "$cse_lt").expression;
    sourceVariable(rhs.value2).name = "ordReverse";
  });
  reject("missing alias declaration type", baseAliased, "addInt", arithSelections, m => {
    annotation(sourceBinding(m, "$cse_add").node).type = Nothing.value;
  });
  reject("contradictory alias declaration type", baseAliased, "addInt", arithSelections, m => {
    annotation(sourceBinding(m, "$cse_add").node).type = new Just(C.Int.value);
  });
  reject("missing alias RHS type", baseAliased, "addInt", arithSelections, m => {
    annotation(sourceBinding(m, "$cse_add").expression).type = Nothing.value;
  });
  reject("contradictory alias RHS type", baseAliased, "addInt", arithSelections, m => {
    annotation(sourceBinding(m, "$cse_add").expression).type = new Just(C.Boolean.value);
  });
  reject("missing alias reference type", baseAliased, "addInt", arithSelections, m => {
    const call = sourceApplication(sourceBinding(m, "addInt").expression.value2.value2, 2, "call");
    annotation(call.head).type = Nothing.value;
  });
  reject("contradictory alias reference type", baseAliased, "addInt", arithSelections, m => {
    const call = sourceApplication(sourceBinding(m, "addInt").expression.value2.value2, 2, "call");
    annotation(call.head).type = new Just(C.Int.value);
  });
  reject("missing call result type", baseAliased, "addInt", arithSelections, m => {
    annotation(sourceBinding(m, "addInt").expression.value2.value2).type = Nothing.value;
  });
  reject("contradictory call result type", baseAliased, "addInt", arithSelections, m => {
    annotation(sourceBinding(m, "addInt").expression.value2.value2).type = new Just(C.Boolean.value);
  });
  reject("missing operand type", baseAliased, "addInt", arithSelections, m => {
    const call = sourceApplication(sourceBinding(m, "addInt").expression.value2.value2, 2, "call");
    annotation(call.args[1]).type = Nothing.value;
  });
  reject("unqualified local reference matching alias name", baseAliased, "addInt", arithSelections, m => {
    const call = sourceApplication(sourceBinding(m, "addInt").expression.value2.value2, 2, "call");
    sourceVariable(call.head).owner = Nothing.value;
  });
  reject("foreign module reference matching alias name", baseAliased, "addInt", arithSelections, m => {
    const call = sourceApplication(sourceBinding(m, "addInt").expression.value2.value2, 2, "call");
    sourceVariable(call.head).owner = new Just("Other.Module");
  });
  reject("TypeApp wrapped around alias reference", baseAliased, "addInt", arithSelections, m => {
    const call = sourceApplication(sourceBinding(m, "addInt").expression.value2.value2, 2, "call");
    call.head = new C.ExprTypeApp(clone(annotation(call.head)), call.head, C.Int.value);
  });
  reject("recursive alias binding", baseAliased, "addInt", arithSelections, m => {
    const aliasGroup = m.decls[0];
    m.decls[0] = new C.Rec([aliasGroup.value0]);
  });
  reject("duplicate top-level alias declaration", baseAliased, "addInt", arithSelections, m => {
    const dup = clone(m.decls[0]);
    m.decls.push(dup);
  });
  reject("alias shadowed by foreign declaration", baseAliased, "addInt", arithSelections, m => {
    m.foreign = Map.insert(C.ordIdent)("$cse_add")(makeAnn(C.Int.value))(m.foreign);
  });
  reject("cyclic non-recursive alias pair", baseAliased, "addInt", arithSelections, m => {
    const fnType = annotation(sourceBinding(m, "$cse_add").node).type.value0;
    m.decls[0] = new C.NonRec(new C.Binding(
      makeAnn(fnType),
      "$cse_add",
      new C.ExprVar(makeAnn(fnType), new C.Qualified(new Just(m.name), "$cse_other")),
    ));
    m.decls.splice(1, 0, new C.NonRec(new C.Binding(
      makeAnn(fnType),
      "$cse_other",
      new C.ExprVar(makeAnn(fnType), new C.Qualified(new Just(m.name), "$cse_add")),
    )));
  });

  // 5. End-to-end NativeMutableModule integration with a real ADT module using CSE aliases.
  const treePurs = `module AliasedTree where

import Prelude

data Color = R | B
data Tree = E | T Color Tree Int Tree

balance :: Color -> Tree -> Int -> Tree -> Tree
balance B (T R (T R a x b) y c) z d = T R (T B a x b) y (T B c z d)
balance B (T R a x (T R b y c)) z d = T R (T B a x b) y (T B c z d)
balance B a x (T R (T R b y c) z d) = T R (T B a x b) y (T B c z d)
balance B a x (T R b y (T R c z d)) = T R (T B a x b) y (T B c z d)
balance color a x b = T color a x b

ins :: Int -> Tree -> Tree
ins x E = T R E x E
ins x s@(T color a y b) =
  if x < y then balance color (ins x a) y b
  else if x > y then balance color a y (ins x b)
  else s

makeBlack :: Tree -> Tree
makeBlack (T _ a y b) = T B a y b
makeBlack E = E

insert :: Int -> Tree -> Tree
insert x s = makeBlack (ins x s)

buildTree :: Int -> Tree -> Tree
buildTree 0 t = t
buildTree n t = buildTree (n - 1) (insert n t)

maxInt :: Int -> Int -> Int
maxInt x y = if x > y then x else y

depth :: Tree -> Int
depth E = 0
depth (T _ a _ b) = 1 + maxInt (depth a) (depth b)
`;
  await writeFile(join(directory, "AliasedTree.purs"), treePurs);
  compileFixtures(directory, [join(directory, "AliasedTree.purs"), join(prelude, "**/*.purs")], { transcript });
  const treeCore = (await readPreparedCoreFn(directory)).get("AliasedTree");
  assert.ok(treeCore, "AliasedTree compiled");
  yes(NativeMutable.compileMixed(treeCore)(Map.empty) instanceof Just,
    "AliasedTree: baseline compiles via compileMixed before lifting aliases");
  // Lift all canonical <, >, -, + in AliasedTree into top-level $cse_* aliases just like mu CSE.
  const cseTree = clone(treeCore);
  let cseIdx = 0;
  for (const b of sourceBindings(cseTree)) {
    for (const callNode of allSelections(b.node)) {
      const app = sourceApplication(callNode, 3, "tree op");
      const dictApp = app.nodes[0].node;
      const dictType = annotation(dictApp).type.value0;
      const aliasName = `$cse_${cseIdx++}`;
      cseTree.decls.unshift(new C.NonRec(new C.Binding(makeAnn(dictType), aliasName, clone(dictApp))));
      app.nodes[1].fn = new C.ExprVar(makeAnn(dictType), new C.Qualified(new Just(cseTree.name), aliasName));
    }
  }
  yes(cseIdx >= 4, "AliasedTree lifted at least 4 canonical Int ops into $cse_* aliases");
  yes(NativeMutable.compileMixed(cseTree)(Map.empty) instanceof Nothing,
    "AliasedTree: compileMixed rejects unexpanded $cse_* aliases");
  const expandedTree = expandModule(cseTree);
  const compiledTree = NativeMutable.compileMixed(expandedTree)(Map.empty);
  yes(compiledTree instanceof Just, "AliasedTree: compileMixed succeeds after expandModule");
  const treeFs = printModule(compiledTree.value0);
  yes(treeFs.includes("AliasedTree_Tusd_Ctor_Node") && treeFs.includes("AliasedTree_balance_adt_native_node"),
    "AliasedTree: mutable class nodes and _node specialization emitted");

  const poisonedDicts = `
let Data_Semiring_semiringInt : obj = box ()
let Data_Semiring_add : obj = box (fun (_: obj) -> box (fun (_: obj) -> box (fun (_: obj) -> failwith "unexpected boxed add")))
let Data_Ring_ringInt : obj = box ()
let Data_Ring_sub : obj = box (fun (_: obj) -> box (fun (_: obj) -> box (fun (_: obj) -> failwith "unexpected boxed sub")))
let Data_Ord_ordInt : obj = box ()
let Data_Ord_lessThan : obj = box (fun (_: obj) -> box (fun (_: obj) -> box (fun (_: obj) -> failwith "unexpected boxed lessThan")))
let Data_Ord_greaterThan : obj = box (fun (_: obj) -> box (fun (_: obj) -> box (fun (_: obj) -> failwith "unexpected boxed greaterThan")))
`;
  const runScript = `${preludeFs}\n\n${poisonedDicts}\n\n${treeFs}\n\nlet t = sharpurs_apply (sharpurs_apply AliasedTree_buildTree (box 100)) AliasedTree_E\nlet d = unbox<int> (sharpurs_apply AliasedTree_depth t)\nif d < 6 || d > 14 then failwithf "unexpected RBTree depth: %d" d\nprintfn "int-aliases runtime: depth=%d ok" d\n`;
  await writeFile(join(directory, "aliased-tree.fsx"), runScript);
  const run = runFsharp(directory, "aliased-tree.fsx", { optimize: true, transcript });
  assert.doesNotMatch(run.stderr, /warning FS\d+/, "AliasedTree compiles without F# warnings");
  console.log(run.stdout.trim());
  console.log(`int-aliases converter: ${checks} checks passed`);
});
