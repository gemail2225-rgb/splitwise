// Firestore-backed state and balance calculations.
window.SplitwiseStore = {
  state: { currency: "₹", activeNav: "groups", groupDetailTab: "expenses", expandedBalanceMember: null, searchQuery: "", simplifyDebts: true, friends: [], groups: [], expenses: [], activities: [] },
  init() {},
  getDefaultState() { return { ...this.state }; },
  getPersonName(id, currentUser) { if (id === currentUser?.uid) return currentUser.name || "Member"; return this.state.friends.find(x => x.id === id)?.name || this.state.groups.flatMap(g => g.testMembers || []).find(m => m.id === id)?.name || "Member"; },
  getPersonShortName(id) { if (id === window.AuthService?.currentUser?.uid) return window.AuthService.currentUser.name || "Member"; return this.state.friends.find(x => x.id === id)?.name || this.state.groups.flatMap(g => g.testMembers || []).find(m => m.id === id)?.name || "Member"; },
  computeFriendBalances(filterGroupId = null) {
    const uid = window.AuthService?.currentUser?.uid; const balances = {};
    this.state.friends.forEach(f => { balances[f.id] = 0; });
    (filterGroupId ? this.state.expenses.filter(e => e.groupId === filterGroupId) : this.state.expenses).forEach(exp => {
      Object.entries(exp.splits || {}).forEach(([memberId, value]) => {
        const share = Number(value) || 0; if (memberId === exp.paidBy) return;
        if (exp.paidBy === uid) balances[memberId] = (balances[memberId] || 0) + share;
        if (memberId === uid) balances[exp.paidBy] = (balances[exp.paidBy] || 0) - share;
      });
    });
    Object.keys(balances).forEach(k => balances[k] = Math.round(balances[k] * 100) / 100); return balances;
  },
  computeGroupMemberBalances(groupId) {
    const group = this.state.groups.find(g => g.id === groupId); if (!group) return {};
    const nets = Object.fromEntries(group.members.map(id => [id, 0]));
    this.state.expenses.filter(e => e.groupId === groupId).forEach(e => {
      nets[e.paidBy] = (nets[e.paidBy] || 0) + (Number(e.amount) || 0);
      Object.entries(e.splits || {}).forEach(([id, share]) => nets[id] = (nets[id] || 0) - (Number(share) || 0));
    });
    Object.keys(nets).forEach(k => nets[k] = Math.round(nets[k] * 100) / 100); return nets;
  },
  computeGroupOwingBreakdown(groupId) {
    const expenses = this.state.expenses.filter(expense => expense.groupId === groupId);
    const group = this.state.groups.find(item => item.id === groupId);
    const members = new Set(group?.members || []);
    expenses.forEach(expense => { if (expense.paidBy) members.add(expense.paidBy); Object.keys(expense.splits || {}).forEach(id => members.add(id)); });
    const gross = Object.fromEntries([...members].map(id => [id, {}]));
    expenses.forEach(expense => {
      Object.entries(expense.splits || {}).forEach(([debtorId, value]) => {
        if (debtorId === expense.paidBy) return;
        const amount = Number(value) || 0;
        gross[debtorId] ||= {};
        gross[debtorId][expense.paidBy] = (gross[debtorId][expense.paidBy] || 0) + amount;
      });
    });
    const result = Object.fromEntries([...members].map(id => [id, {}]));
    const ids = [...members];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const first = ids[i], second = ids[j];
      const net = Math.round(((gross[first]?.[second] || 0) - (gross[second]?.[first] || 0)) * 100) / 100;
      if (net > 0.005) result[first][second] = net;
      else if (net < -0.005) result[second][first] = -net;
    }
    return result;
  },
  computeSimplifiedDebts(groupId = null) {
    const nets = {}; const expenses = groupId ? this.state.expenses.filter(e => e.groupId === groupId) : this.state.expenses;
    expenses.forEach(e => { nets[e.paidBy] = (nets[e.paidBy] || 0) + (Number(e.amount) || 0); Object.entries(e.splits || {}).forEach(([id, share]) => nets[id] = (nets[id] || 0) - (Number(share) || 0)); });
    const debtors = [], creditors = []; Object.entries(nets).forEach(([id, balance]) => { const n = Math.round(balance * 100) / 100; if (n < -0.01) debtors.push({ id, amount: -n }); else if (n > 0.01) creditors.push({ id, amount: n }); });
    debtors.sort((a,b) => b.amount-a.amount); creditors.sort((a,b) => b.amount-a.amount);
    const tx = []; let i=0,j=0; while(i<debtors.length&&j<creditors.length){const d=debtors[i],c=creditors[j],amount=Math.round(Math.min(d.amount,c.amount)*100)/100;tx.push({from:d.id,to:c.id,amount,groupId:groupId||null});d.amount=Math.round((d.amount-amount)*100)/100;c.amount=Math.round((c.amount-amount)*100)/100;if(d.amount<=.01)i++;if(c.amount<=.01)j++;} return tx;
  }
};
