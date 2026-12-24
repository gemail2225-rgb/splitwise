import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const context = { console, setTimeout() {}, clearTimeout() {} };
context.window = context;
context.addEventListener = () => {};
vm.createContext(context);
vm.runInContext(readFileSync(new URL("../js/store.js", import.meta.url), "utf8"), context);
vm.runInContext(readFileSync(new URL("../js/app.js", import.meta.url), "utf8"), context);

const store = context.SplitwiseStore;
const appEval = source => vm.runInContext(source, context);
const plain = value => JSON.parse(JSON.stringify(value));

test("equal split assigns remaining paise and always reconciles", () => {
  const result = plain(appEval('calculateEqualShares(10, ["a", "b", "c"])'));
  assert.deepEqual(result, { a: 3.34, b: 3.33, c: 3.33 });
  assert.equal(Math.round(Object.values(result).reduce((a, b) => a + b, 0) * 100), 1000);
});

test("percentage split allocates paise and reconciles to the entered total", () => {
  const result = plain(appEval('allocatePercentShares(10, [["a", 33.3], ["b", 33.3], ["c", 33.4]])'));
  assert.deepEqual(result, { a: 3.33, b: 3.33, c: 3.34 });
  assert.equal(Math.round(Object.values(result).reduce((a, b) => a + b, 0) * 100), 1000);
});

test("friend balances use the active signed-in UID", () => {
  context.AuthService = { currentUser: { uid: "alice" } };
  store.state.friends = [{ id: "bob", name: "Bob" }, { id: "cara", name: "Cara" }];
  store.state.expenses = [{ paidBy: "alice", amount: 10, splits: { alice: 3.34, bob: 3.33, cara: 3.33 }, groupId: "trip" }];
  assert.deepEqual(plain(store.computeFriendBalances()), { bob: 3.33, cara: 3.33 });
  context.AuthService.currentUser.uid = "bob";
  store.state.friends = [{ id: "alice", name: "Alice" }, { id: "cara", name: "Cara" }];
  assert.deepEqual(plain(store.computeFriendBalances()), { alice: -3.33, cara: 0 });
});

test("group balances net to zero and group debt simplification stays in that group", () => {
  context.AuthService.currentUser.uid = "alice";
  store.state.groups = [{ id: "trip", members: ["alice", "bob", "cara"] }];
  store.state.expenses = [{ paidBy: "alice", amount: 10, splits: { alice: 3.34, bob: 3.33, cara: 3.33 }, groupId: "trip" }];
  const balances = plain(store.computeGroupMemberBalances("trip"));
  assert.deepEqual(balances, { alice: 6.66, bob: -3.33, cara: -3.33 });
  assert.equal(Math.round(Object.values(balances).reduce((a, b) => a + b, 0) * 100), 0);
  const transactions = plain(store.computeSimplifiedDebts("trip"));
  assert.ok(transactions.every(tx => tx.groupId === "trip"));
  assert.equal(Math.round(transactions.reduce((sum, tx) => sum + tx.amount, 0) * 100), 666);
});

test("global debt simplification never assigns a payment to an arbitrary group", () => {
  store.state.expenses = [{ paidBy: "alice", amount: 10, splits: { alice: 5, bob: 5 }, groupId: "trip" }];
  const transactions = plain(store.computeSimplifiedDebts());
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].groupId, null);
});

test("activity names the real expense payer instead of reusing the author's 'You' text", () => {
  context.AuthService = { currentUser: { uid: "anonymous", name: "Anonymous" } };
  store.state.friends = [{ id: "dev", name: "Dev Pratap" }];
  store.state.expenses = [{ id: "old-expense", description: "t1", paidBy: "dev" }];
  const presentation = plain(appEval('getActivityPresentation({ type: "expense", text: "You added \'t1\' in test", expenseId: "old-expense" })'));
  assert.equal(presentation.title, "Dev Pratap added 't1'");
  assert.equal(presentation.detail, "Paid by Dev Pratap");
});

test("activity distinguishes the person who entered an expense from its payer", () => {
  context.AuthService = { currentUser: { uid: "anonymous", name: "Anonymous" } };
  store.state.friends = [{ id: "dev", name: "Dev Pratap" }];
  store.state.expenses = [];
  const presentation = plain(appEval('getActivityPresentation({ type: "expense", actorId: "anonymous", paidBy: "dev", description: "t2" })'));
  assert.equal(presentation.title, "Anonymous added 't2'");
  assert.equal(presentation.detail, "Paid by Dev Pratap");
});

test("group balance breakdown names who owes whom and nets recorded payments", () => {
  context.AuthService = { currentUser: { uid: "alice", name: "Alice" } };
  store.state.groups = [{ id: "trip", members: ["alice", "bob"] }];
  store.state.expenses = [
    { groupId: "trip", paidBy: "bob", amount: 30, splits: { bob: 0, alice: 30 } },
    { groupId: "trip", paidBy: "alice", amount: 10, splits: { alice: 0, bob: 10 }, isSettlement: true }
  ];
  assert.deepEqual(plain(store.computeGroupOwingBreakdown("trip")), { alice: { bob: 20 }, bob: {} });
  assert.deepEqual(plain(store.computeGroupMemberBalances("trip")), { alice: -20, bob: 20 });
});
