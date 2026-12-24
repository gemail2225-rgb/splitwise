// js/app.js
// Main UI Controller, Simplify Debts, Expense Detail/Edit/Comments & Firebase Google Login

const CATEGORY_ICONS = {
  Dining: "🍽️",
  Groceries: "🛒",
  Hotel: "🏨",
  Utilities: "⚡",
  Transport: "🚕",
  Entertainment: "🎬",
  Settlement: "🤝",
  General: "🧾"
};

let currentSplitType = "equal";
let editingExpenseId = null;
let inspectedExpenseId = null;
let editingExpenseSplits = null;
let notificationUserId = null;
let notificationSeenAt = Date.now();
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));

function formatMoney(amount) {
  const c = SplitwiseStore.state.currency || "₹";
  const absVal = Math.abs(Number(amount) || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return c + absVal;
}

function getExpenseMembers() {
  const groupId = document.getElementById("exp-group-select").value;
  return SplitwiseStore.state.groups.find(g => g.id === groupId)?.members || [];
}

function calculateEqualShares(amount, memberIds) {
  const cents = Math.round((Number(amount) || 0) * 100), base = Math.floor(cents / memberIds.length), remainder = cents - base * memberIds.length;
  return Object.fromEntries(memberIds.map((id, index) => [id, (base + (index < remainder ? 1 : 0)) / 100]));
}

function allocatePercentShares(amount, entries) {
  const totalCents = Math.round(amount * 100);
  const percentTotal = entries.reduce((sum, [, pct]) => sum + pct, 0);
  const raw = entries.map(([id, pct]) => ({ id, cents: totalCents * pct / percentTotal }));
  const shares = raw.map(x => Math.floor(x.cents));
  let remainder = totalCents - shares.reduce((sum, value) => sum + value, 0);
  raw.map((x, i) => ({ i, fraction: x.cents - shares[i] })).sort((a, b) => b.fraction - a.fraction).slice(0, remainder).forEach(x => shares[x.i]++);
  return Object.fromEntries(raw.map((x, i) => [x.id, shares[i] / 100]));
}

function timestampMillis(value) { return typeof value?.toMillis === "function" ? value.toMillis() : (Number(value) || 0); }

function relativeTime(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - timestampMillis(value)) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} minutes ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hours ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)} days ago`;
  return new Date(timestampMillis(value)).toLocaleDateString();
}

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  const bg = type === "error" ? "bg-rose-600" : "bg-slate-900";
  toast.className = `${bg} text-white px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium flex items-center gap-2 transition-all duration-300`;
  toast.innerHTML = `<span>${type === "error" ? "⚠️" : "✅"}</span><span>${esc(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 300);
  }, 2800);
}

function renderAll() {
  const user = AuthService.currentUser;
  const authScreen = document.getElementById("google-login-screen");
  const appShell = document.getElementById("app-shell");

  if (!user) {
    authScreen.classList.remove("hidden");
    appShell.classList.add("hidden");
    return;
  }

  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  if (notificationUserId !== user.uid) { notificationUserId = user.uid; notificationSeenAt = Date.now(); }

  document.getElementById("top-user-avatar").textContent = user.avatar || "U";
  document.getElementById("top-user-name").textContent = user.name;
  document.getElementById("top-user-email").textContent = user.email;
  const activeSection = navSectionFor(SplitwiseStore.state.activeNav);
  if (activeSection === "activity") notificationSeenAt = Math.max(Date.now(), ...SplitwiseStore.state.activities.map(a=>timestampMillis(a.timestamp)));
  const navIds = { groups: "mob-nav-groups", friends: "mob-nav-friends", activity: "mob-nav-activity", account: "mob-nav-account" };
  Object.entries(navIds).forEach(([section,id])=>document.getElementById(id)?.classList.toggle("active", activeSection===section));
  document.getElementById("activity-notification-dot")?.classList.toggle("hidden", !SplitwiseStore.state.activities.some(a=>timestampMillis(a.timestamp)>notificationSeenAt));
  const isGroupPage = SplitwiseStore.state.activeNav.startsWith("group:");
  appShell.classList.toggle("is-group-page",isGroupPage);
  document.getElementById("open-expense-modal-btn").classList.toggle("hidden", !isGroupPage);
  document.getElementById("open-settle-modal-btn").classList.toggle("hidden", !isGroupPage);
  const workspace=document.getElementById("main-workspace"), sidebar=document.getElementById("right-sidebar-shell");
  workspace.classList.toggle("md:col-span-9",!isGroupPage); workspace.classList.toggle("lg:col-span-10",!isGroupPage);
  workspace.classList.toggle("md:col-span-6",isGroupPage); workspace.classList.toggle("lg:col-span-7",isGroupPage);
  sidebar.classList.add("hidden"); sidebar.classList.toggle("md:block",isGroupPage);

  renderLeftMenu();
  renderMainCenter();
  renderRightSidebar();
}

function selectNav(navKey) {
  SplitwiseStore.state.activeNav = navKey;
  if (navSectionFor(navKey) === "activity") notificationSeenAt = Date.now();
  renderAll();
}

function renderLeftMenu() {
  const state = SplitwiseStore.state;
  const active = state.activeNav;
  const activeSection = navSectionFor(active);
  [["nav-dashboard","groups"],["nav-recent","activity"],["nav-all","friends"],["nav-account","account"]].forEach(([id,key])=>document.getElementById(id)?.classList.toggle("active",activeSection===key));

  const groupsListEl = document.getElementById("sidebar-groups-list");
  groupsListEl.innerHTML = "";
  state.groups.forEach(g => {
    const key = `group:${g.id}`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `nav-item w-full text-left px-3 py-2 rounded-r-md text-sm flex items-center justify-between hover:bg-slate-100 transition ${active === key ? "active" : "text-slate-700"}`;
    const icon = g.type === "Trip" ? "✈️" : g.type === "Home" ? "🏠" : "🍕";
    btn.innerHTML = `
      <span class="flex items-center gap-2 truncate">
        <span>${icon}</span>
        <span class="truncate">${esc(g.name)}</span>
      </span>
      <span class="text-xs text-slate-400">${g.members.length}</span>
    `;
    btn.addEventListener("click", () => selectNav(key));
    groupsListEl.appendChild(btn);
  });

  const friendsListEl = document.getElementById("sidebar-friends-list");
  const balances = SplitwiseStore.computeFriendBalances();
  friendsListEl.innerHTML = "";
  state.friends.forEach(f => {
    const key = `friend:${f.id}`;
    const bal = balances[f.id] || 0;
    const balBadge = bal > 0
      ? `<span class="text-xs font-semibold text-emerald-600">+${formatMoney(bal)}</span>`
      : bal < 0
      ? `<span class="text-xs font-semibold text-orange-600">-${formatMoney(bal)}</span>`
      : `<span class="text-[11px] text-slate-400">settled</span>`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `nav-item w-full text-left px-3 py-2 rounded-r-md text-sm flex items-center justify-between hover:bg-slate-100 transition ${active === key ? "active" : "text-slate-700"}`;
    btn.innerHTML = `
      <span class="flex items-center gap-2 truncate">
        <span class="w-5 h-5 rounded-full ${f.color || "bg-teal-500"} text-white text-[10px] font-bold flex items-center justify-center">${esc(f.name[0])}</span>
        <span class="truncate">${esc(f.name)}</span>
      </span>
      ${balBadge}
    `;
    btn.addEventListener("click", () => selectNav(key));
    friendsListEl.appendChild(btn);
  });
}

function navSectionFor(active) {
  if (active.startsWith("group:")) return "groups";
  if (active.startsWith("friend:")) return "friends";
  return active;
}

function getActivityPresentation(activity) {
  const expense = SplitwiseStore.state.expenses.find(item => item.id === activity.expenseId);
  const actorId = activity.actorId || expense?.createdBy || ((activity.type === "expense" || activity.type === "settlement") ? expense?.paidBy : null);
  const actorName = actorId ? SplitwiseStore.getPersonShortName(actorId) : "A group member";
  const legacyDescription = String(activity.text || "").match(/(?:added|updated|Deleted) '([^']+)'/i)?.[1];
  const description = activity.description || expense?.description || legacyDescription || "expense";
  const paidById = activity.paidBy || expense?.paidBy;
  const recipientId = activity.recipientId || (paidById ? Object.keys(activity.splits || expense?.splits || {}).find(id => id !== paidById) : null);
  const payerName = paidById ? SplitwiseStore.getPersonShortName(paidById) : null;

  if (activity.type === "settlement") {
    const recipientName = recipientId ? SplitwiseStore.getPersonShortName(recipientId) : "a group member";
    return { title: `${payerName || actorName} paid ${recipientName}`, detail: payerName ? `Paid by ${payerName}` : "Settlement" };
  }
  if (activity.type === "delete") return { title: `${actorName} deleted '${description}'`, detail: payerName ? `Paid by ${payerName}` : "Expense deleted" };
  if (activity.type === "edit") return { title: `${actorName} updated '${description}'`, detail: payerName ? `Paid by ${payerName}` : "Expense updated" };
  if (activity.type === "expense") return { title: `${actorName} added '${description}'`, detail: payerName ? `Paid by ${payerName}` : "Expense added" };

  const legacyText = String(activity.text || "Group update");
  return { title: actorId ? legacyText.replace(/^You\b/, actorName) : legacyText, detail: payerName ? `Paid by ${payerName}` : "Group update" };
}

function renderActivityItems(activities) {
  if (!activities.length) return `<div class="p-8 text-center text-sm text-slate-400">Nothing here yet. Group updates will show up here.</div>`;
  return `<div class="divide-y divide-slate-200">${[...activities].sort((a,b)=>timestampMillis(b.timestamp)-timestampMillis(a.timestamp)).map(act=>{
    const group = SplitwiseStore.state.groups.find(g=>g.id===act.groupId);
    const icon = act.type === "settlement" ? "↔" : act.type === "delete" ? "−" : act.type === "edit" ? "✎" : "▤";
    const presentation = getActivityPresentation(act);
    const timeAndGroup = `${group?.name || "Group"} · ${act.timestamp ? relativeTime(act.timestamp) : act.time || "Recently"}`;
    return `<article class="activity-row flex items-center gap-3 p-4"><span class="activity-icon">${icon}</span><div class="min-w-0 flex-1"><p class="text-sm font-medium text-slate-800">${esc(presentation.title)}</p><p class="text-xs text-slate-400 mt-1">${esc(timeAndGroup)} · ${esc(presentation.detail)}</p></div>${Number(act.amount) ? `<span class="text-sm font-semibold text-slate-700">${formatMoney(act.amount)}</span>` : ""}</article>`;
  }).join("")}</div>`;
}

function renderGroupsHome() {
  const state=SplitwiseStore.state, body=document.getElementById("main-view-body");
  const balances=SplitwiseStore.computeFriendBalances();
  const overall=Object.values(balances).reduce((sum,value)=>sum+value,0);
  document.getElementById("main-view-title").textContent="Groups";
  document.getElementById("main-view-subtitle").textContent="Your shared expenses in one place";
  const currentName=esc(AuthService.currentUser.name||"You");
  body.innerHTML=`<section class="groups-overview px-5 py-6"><p class="text-xs font-semibold uppercase tracking-wider text-slate-400">Overall, ${currentName} ${overall>=0?"is owed":"owes"}</p><p class="text-2xl font-bold mt-1 ${overall>=0?"text-emerald-600":"text-orange-600"}">${formatMoney(Math.abs(overall))}</p></section><div class="px-5 py-4 flex items-center justify-between"><h2 class="text-xs font-bold uppercase tracking-wider text-slate-400">Groups</h2><button type="button" id="groups-new-group" class="text-sm font-semibold text-teal-700">+ Start a new group</button></div>${state.groups.length?`<div class="group-card-list px-4 pb-6 space-y-2">${state.groups.map(g=>{const net=SplitwiseStore.computeGroupMemberBalances(g.id)[AuthService.currentUser.uid]||0;const icon=g.type==="Trip"?"✈":"⌂";return `<button type="button" data-open-group="${esc(g.id)}" class="group-home-card w-full flex items-center gap-4 p-3 text-left rounded-xl border border-slate-200 bg-white"><span class="group-home-icon">${icon}</span><span class="min-w-0 flex-1"><strong class="block truncate text-base text-slate-800">${esc(g.name)}</strong><span class="block text-sm text-slate-400 mt-1">${g.members.length} people</span><span class="block text-sm font-semibold mt-1 ${net>0?"text-emerald-600":net<0?"text-orange-600":"text-slate-400"}">${net>0?`${currentName} is owed ${formatMoney(net)}`:net<0?`${currentName} owes ${formatMoney(Math.abs(net))}`:"Settled up"}</span></span><span class="text-slate-400 text-xl">›</span></button>`;}).join("")}</div>`:`<div class="p-8 text-center"><div class="text-4xl mb-3">👥</div><h2 class="text-lg font-semibold">Create your first group</h2><p class="mt-2 text-sm text-slate-500">Start a group to share expenses and invite people.</p><button type="button" id="groups-empty-create" class="mt-5 sw-teal-bg text-white px-4 py-2 rounded-lg text-sm font-semibold">Create a group</button></div>`}`;
  body.querySelectorAll("[data-open-group]").forEach(btn=>btn.addEventListener("click",()=>{state.groupDetailTab="expenses";selectNav(`group:${btn.dataset.openGroup}`);}));
  document.getElementById("groups-new-group")?.addEventListener("click",openGroupModal);
  document.getElementById("groups-empty-create")?.addEventListener("click",openGroupModal);
}

function renderFriendsPage() {
  const state=SplitwiseStore.state, body=document.getElementById("main-view-body"), balances=SplitwiseStore.computeFriendBalances();
  document.getElementById("main-view-title").textContent="Friends";
  document.getElementById("main-view-subtitle").textContent="People you share groups and expenses with";
  const currentName=esc(AuthService.currentUser.name||"You");
  body.innerHTML=`<div class="px-5 py-4 flex justify-end"><button type="button" id="friends-invite" class="text-sm font-semibold text-teal-700">+ Add people to a group</button></div>${state.friends.length?`<div class="divide-y divide-slate-100">${state.friends.map(f=>{const net=balances[f.id]||0;return `<button type="button" data-open-friend="${esc(f.id)}" class="w-full flex items-center gap-3 p-4 text-left"><span class="friend-avatar">${esc((f.name||"?")[0])}</span><span class="min-w-0 flex-1"><strong class="block truncate text-sm text-slate-800">${esc(f.name)}</strong><span class="block truncate text-xs text-slate-400 mt-1">${esc(f.email||"")}</span></span><span class="text-right text-xs font-semibold ${net<0?"text-orange-600":net>0?"text-emerald-600":"text-slate-400"}">${net<0?`${currentName} owes ${esc(f.name)} ${formatMoney(-net)}`:net>0?`${esc(f.name)} owes ${currentName} ${formatMoney(net)}`:"Settled up"}</span></button>`;}).join("")}</div>`:`<div class="p-8 text-center"><div class="text-4xl mb-3">🧑</div><h2 class="text-lg font-semibold">No friends yet</h2><p class="mt-2 text-sm text-slate-500">Add someone while creating a group or invite them from a group page.</p></div>`}`;
  body.querySelectorAll("[data-open-friend]").forEach(btn=>btn.addEventListener("click",()=>selectNav(`friend:${btn.dataset.openFriend}`)));
  document.getElementById("friends-invite")?.addEventListener("click",openFriendModal);
}

function renderActivityPage() {
  document.getElementById("main-view-title").textContent="Activity";
  document.getElementById("main-view-subtitle").textContent="Updates from your groups";
  document.getElementById("main-view-body").innerHTML=renderActivityItems(SplitwiseStore.state.activities);
}

function renderAccountPage() {
  const user=AuthService.currentUser;
  document.getElementById("main-view-title").textContent="Account";
  document.getElementById("main-view-subtitle").textContent="Your profile and app settings";
  document.getElementById("main-view-body").innerHTML=`<div class="account-card mx-auto max-w-lg p-5"><div class="flex items-center gap-4 pb-5 border-b border-slate-200"><span class="account-avatar">${esc((user.name||"U")[0])}</span><div class="min-w-0"><h2 class="font-semibold text-lg truncate">${esc(user.name)}</h2><p class="text-sm text-slate-500 truncate">${esc(user.email)}</p></div></div><form id="account-name-form" class="py-5 space-y-3"><label for="account-name-input" class="block text-sm font-semibold">Name</label><input id="account-name-input" maxlength="80" required value="${esc(user.name)}" class="w-full px-3 py-3 rounded-lg border border-slate-300 text-sm"><button class="sw-teal-bg text-white px-4 py-2 rounded-lg text-sm font-semibold">Save name</button></form><div class="border-t border-slate-200 py-4 flex items-center justify-between"><div><p class="font-semibold text-sm">Currency</p><p class="text-xs text-slate-500 mt-1">All group totals are in Indian rupees</p></div><span class="font-bold text-teal-700">₹ INR</span></div><div class="border-t border-slate-200 py-4"><p class="font-semibold text-sm">Notifications</p><p class="text-xs text-slate-500 mt-1">New group activity appears in the Activity tab with a badge.</p></div><button type="button" id="account-signout" class="mt-2 text-sm font-semibold text-rose-600">Sign out</button></div>`;
  document.getElementById("account-name-form").addEventListener("submit",async e=>{e.preventDefault();const name=document.getElementById("account-name-input").value.trim();try{await AuthService.updateDisplayName(name);renderAll();showToast("Name updated");}catch(error){showToast(error.message||"Could not update name","error");}});
  document.getElementById("account-signout").addEventListener("click",async()=>{await AuthService.signOut();showToast("Signed out");});
}

function renderGroupDetailPage(groupId) {
  const state=SplitwiseStore.state, group=state.groups.find(g=>g.id===groupId), body=document.getElementById("main-view-body");
  if(!group){body.innerHTML=`<div class="p-10 text-center text-sm text-slate-400">Opening group…</div>`;return;}
  const uid=AuthService.currentUser.uid, items=state.expenses.filter(e=>e.groupId===groupId).sort((a,b)=>timestampMillis(b.createdAt)-timestampMillis(a.createdAt));
  const activities=state.activities.filter(a=>a.groupId===groupId);
  const expenses=items.filter(e=>!e.isSettlement), total=expenses.reduce((sum,e)=>sum+(Number(e.amount)||0),0), share=expenses.reduce((sum,e)=>sum+(Number(e.splits?.[uid])||0),0);
  const myBalance=SplitwiseStore.computeGroupMemberBalances(groupId)[uid]||0, tab=state.groupDetailTab||"expenses", currentName=esc(AuthService.currentUser.name||"You");
  document.getElementById("main-view-title").textContent=group.name;
  document.getElementById("main-view-subtitle").textContent=`${group.type||"Group"} · ${group.members.length} people`;
  let panel="";
  if(tab==="totals") panel=`<div class="grid grid-cols-2 gap-3 p-4"><div class="group-total-card"><span>Total spent</span><strong>${formatMoney(total)}</strong></div><div class="group-total-card"><span>Your share</span><strong>${formatMoney(share)}</strong></div></div><div class="px-5 pb-5"><p class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">By category</p>${Object.entries(expenses.reduce((out,e)=>{const key=e.category||"General";out[key]=(out[key]||0)+(Number(e.amount)||0);return out;},{})).sort((a,b)=>b[1]-a[1]).map(([cat,amount])=>`<div class="flex justify-between py-3 border-b border-slate-100 text-sm"><span>${esc(cat)}</span><strong>${formatMoney(amount)}</strong></div>`).join("")||`<p class="text-sm text-slate-400">No expenses yet.</p>`}</div>`;
  else if(tab==="balances") {
    const nets=SplitwiseStore.computeGroupMemberBalances(groupId), breakdown=SplitwiseStore.computeGroupOwingBreakdown(groupId);
    const balanceMembers=[...new Set([...group.members,...Object.keys(nets)])];
    panel=`<div class="divide-y divide-slate-100">${balanceMembers.map(id=>{
      const net=nets[id]||0, name=SplitwiseStore.getPersonName(id,AuthService.currentUser), expanded=state.expandedBalanceMember===id;
      const owedTo=Object.entries(breakdown[id]||{}).map(([creditor,amount])=>({debtor:id,creditor,amount}));
      const owedBy=Object.entries(breakdown).filter(([debtor,creditors])=>debtor!==id&&creditors[id]>0).map(([debtor,creditors])=>({debtor,creditor:id,amount:creditors[id]}));
      const links=[...owedTo,...owedBy];
      const totalLabel=net<-.005?`${esc(name)} owes ${formatMoney(Math.abs(net))} in total`:net>.005?`${esc(name)} gets back ${formatMoney(net)} in total`:`${esc(name)} is settled up`;
      return `<section class="group-balance-member"><button type="button" data-balance-member="${esc(id)}" aria-expanded="${expanded}" class="w-full flex items-center justify-between gap-3 p-4 text-left"><span class="flex items-center gap-3 min-w-0"><span class="friend-avatar">${esc((name||"?")[0])}</span><strong class="truncate text-sm">${totalLabel}</strong></span><span class="text-slate-400">${expanded?"⌃":"⌄"}</span></button>${expanded?`<div class="px-4 pb-4 space-y-2">${links.length?links.map(link=>{const canSettle=link.debtor===uid||link.creditor===uid;return `<div class="balance-obligation flex flex-wrap items-center gap-2 pl-10 text-sm"><span class="min-w-0 flex-1">${esc(SplitwiseStore.getPersonName(link.debtor,AuthService.currentUser))} owes ${formatMoney(link.amount)} to ${esc(SplitwiseStore.getPersonName(link.creditor,AuthService.currentUser))}</span>${canSettle?`<button type="button" data-balance-settle="${esc(link.debtor)}|${esc(link.creditor)}|${link.amount}" class="balance-settle-button">Settle up</button>`:""}</div>`;}).join(""):`<p class="pl-10 text-sm text-slate-400">No outstanding amounts with group members.</p>`}</div>`:""}</section>`;
    }).join("")}</div>`;
  }
  else if(tab==="activity") panel=renderActivityItems(activities);
  else panel=items.length?`<div class="divide-y divide-slate-100">${items.map(exp=>{const payer=SplitwiseStore.getPersonShortName(exp.paidBy), mine=Number(exp.splits?.[uid])||0;const net=exp.paidBy===uid?(Number(exp.amount)||0)-mine:-mine;return `<button type="button" data-group-expense="${esc(exp.id)}" class="w-full text-left flex items-center gap-3 p-4"><span class="expense-date-chip">${esc((exp.date||todayISO()).slice(5).replace("-","/")||"")}</span><span class="flex-1 min-w-0"><strong class="block truncate text-sm">${esc(exp.description||"Expense")}</strong><span class="text-xs text-slate-400">${esc(payer)} paid ${formatMoney(exp.amount)}</span></span><span class="text-right"><strong class="block text-sm">${formatMoney(exp.amount)}</strong><span class="text-xs ${net<0?"text-orange-600":"text-emerald-600"}">${exp.isSettlement?"settlement":net<0?`${currentName} borrowed ${formatMoney(-net)}`:net>0?`${currentName} lent ${formatMoney(net)}`:"settled"}</span></span></button>`;}).join("")}</div>`:`<div class="p-10 text-center text-sm text-slate-400">No group expenses yet. Add the first one.</div>`;
  body.innerHTML=`<div class="group-detail-cover p-5 sm:p-7"><button type="button" id="group-back" class="text-sm text-teal-700 font-semibold mb-5">‹ All groups</button><div class="flex items-end justify-between gap-3"><div><span class="text-xs uppercase tracking-wider font-bold text-teal-700">${esc(group.type||"Group")}</span><h2 class="text-2xl sm:text-3xl font-bold mt-1">${esc(group.name)}</h2><p class="text-sm text-slate-500 mt-2">${group.members.length} people</p></div><div class="text-right"><span class="text-xs text-slate-500">${myBalance<0?"You owe":myBalance>0?"You are owed":"Settled up"}</span><strong class="block text-sm ${myBalance<0?"text-orange-600":"text-emerald-600"}">${formatMoney(Math.abs(myBalance))}</strong></div></div></div><div class="grid grid-cols-3 gap-2 px-4 py-3 border-b border-slate-200"><div class="group-total-card compact"><span>Total spent</span><strong>${formatMoney(total)}</strong></div><div class="group-total-card compact"><span>Your share</span><strong>${formatMoney(share)}</strong></div><div class="group-total-card compact"><span>Your balance</span><strong class="${myBalance<0?"text-orange-600":"text-emerald-600"}">${formatMoney(Math.abs(myBalance))}</strong></div></div><div class="group-tabs px-4 py-3 flex gap-2 overflow-x-auto"><button data-group-tab="expenses" class="${tab==="expenses"?"selected":""}">Expenses</button><button data-group-tab="balances" class="${tab==="balances"?"selected":""}">Balances</button><button data-group-tab="totals" class="${tab==="totals"?"selected":""}">Totals</button><button data-group-tab="activity" class="${tab==="activity"?"selected":""}">Activity</button></div>${panel}<div class="group-page-actions flex flex-wrap gap-3 p-4 border-t border-slate-200"><button type="button" id="group-page-members" class="text-sm font-semibold text-teal-700">Add members</button><button type="button" id="group-page-invite" class="text-sm font-semibold text-teal-700">Invite via link</button><button type="button" id="group-page-settle" class="text-sm font-semibold text-teal-700">Settle up</button>${group.createdBy===uid?`<button type="button" id="group-page-delete" class="text-sm font-semibold text-rose-600">Delete group</button>`:`<button type="button" id="group-page-leave" class="text-sm font-semibold text-rose-600">Leave group</button>`}</div><button type="button" id="group-add-expense" class="group-add-expense">▤ <span>Add expense</span></button>`;
  document.getElementById("group-back").addEventListener("click",()=>selectNav("groups"));
  body.querySelectorAll("[data-group-tab]").forEach(btn=>btn.addEventListener("click",()=>{state.groupDetailTab=btn.dataset.groupTab;if(state.groupDetailTab==="balances")state.expandedBalanceMember=uid;renderAll();}));
  body.querySelectorAll("[data-balance-member]").forEach(btn=>btn.addEventListener("click",()=>{state.expandedBalanceMember=state.expandedBalanceMember===btn.dataset.balanceMember?null:btn.dataset.balanceMember;renderAll();}));
  body.querySelectorAll("[data-balance-settle]").forEach(btn=>btn.addEventListener("click",()=>{const [from,to,amount]=btn.dataset.balanceSettle.split("|");openSettleModal({from,to,amount:Number(amount),groupId});}));
  body.querySelectorAll("[data-group-expense]").forEach(btn=>btn.addEventListener("click",()=>openExpenseDetailModal(btn.dataset.groupExpense)));
  document.getElementById("group-add-expense").addEventListener("click",()=>openExpenseModal());
  document.getElementById("group-page-members").addEventListener("click",()=>openMembersModal(groupId));
  document.getElementById("group-page-invite").addEventListener("click",async()=>{try{const token=await DB.createGroupInvite(group.id,group.name,uid);const url=new URL(location.href);url.search=`?join=${encodeURIComponent(token)}`;url.hash="";await navigator.clipboard.writeText(url.toString());showToast("Invite link copied");}catch(error){showToast(error.message||"Could not create invite link","error");}});
  document.getElementById("group-page-settle").addEventListener("click",openSettleModal);
  document.getElementById("group-page-delete")?.addEventListener("click",async()=>{if(!window.confirm(`Delete “${group.name}” and all its expenses and activity for everyone? This cannot be undone.`))return;try{await DB.deleteGroup(groupId,uid);selectNav("groups");showToast("Group deleted");}catch(error){showToast(error.message||"Could not delete group","error");}});
  document.getElementById("group-page-leave")?.addEventListener("click",async()=>{if(!window.confirm(`Leave “${group.name}”?`))return;try{await DB.removeGroupMember(groupId,uid);selectNav("groups");showToast("You left the group");}catch(error){showToast(error.message||"Could not leave group","error");}});
}

function renderMainCenter() {
  const state = SplitwiseStore.state;
  const active = state.activeNav;
  const titleEl = document.getElementById("main-view-title");
  const subtitleEl = document.getElementById("main-view-subtitle");
  const bodyEl = document.getElementById("main-view-body");

  if (active === "groups") { renderGroupsHome(); return; }
  if (active === "friends") { renderFriendsPage(); return; }
  if (active === "activity") { renderActivityPage(); return; }
  if (active === "account") { renderAccountPage(); return; }
  if (active.startsWith("group:")) { renderGroupDetailPage(active.slice(6)); return; }

  const friendBalances = SplitwiseStore.computeFriendBalances();
  let totalOwedToMe = 0;
  let totalIOwe = 0;
  Object.values(friendBalances).forEach(b => {
    if (b > 0) totalOwedToMe += b;
    if (b < 0) totalIOwe += Math.abs(b);
  });
  const totalNet = totalOwedToMe - totalIOwe;

  if (active === "dashboard") {
    titleEl.textContent = "Dashboard";
    subtitleEl.textContent = "Overview of everything you owe and are owed";

    if (!state.groups.length) {
      bodyEl.innerHTML = `<div class="p-12 text-center"><h2 class="text-lg font-semibold text-slate-800">Create your first group</h2><p class="mt-2 text-sm text-slate-500">Start a group to add shared expenses and invite people.</p><button type="button" id="empty-create-group" class="mt-5 sw-teal-bg text-white px-4 py-2 rounded-md text-sm font-semibold">Create your first group</button></div>`;
      document.getElementById("empty-create-group").addEventListener("click", openGroupModal);
      return;
    }

    const youOweList = state.friends.filter(f => (friendBalances[f.id] || 0) < 0);
    const owedToYouList = state.friends.filter(f => (friendBalances[f.id] || 0) > 0);

    bodyEl.innerHTML = `
      <div class="grid grid-cols-3 bg-slate-50 border-b border-slate-200 divide-x divide-slate-200 text-center py-4 px-2">
        <div>
          <p class="text-xs uppercase tracking-wider text-slate-500 font-medium">total balance</p>
          <p class="text-lg sm:text-xl font-bold mt-0.5 ${totalNet >= 0 ? "text-emerald-600" : "text-orange-600"}">
            ${totalNet >= 0 ? "+" : "-"}${formatMoney(totalNet)}
          </p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wider text-slate-500 font-medium">you owe</p>
          <p class="text-lg sm:text-xl font-bold mt-0.5 text-orange-600">
            ${formatMoney(totalIOwe)}
          </p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wider text-slate-500 font-medium">you are owed</p>
          <p class="text-lg sm:text-xl font-bold mt-0.5 text-emerald-600">
            ${formatMoney(totalOwedToMe)}
          </p>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div class="p-5">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">You Owe</h3>
          ${youOweList.length === 0 ? `
            <p class="text-sm text-slate-400 italic py-4">You do not owe anything right now.</p>
          ` : youOweList.map(f => {
            const amt = Math.abs(friendBalances[f.id]);
            return `
              <div class="flex items-center justify-between py-3 border-b border-slate-100 last:border-0">
                <div class="flex items-center gap-3">
                  <div class="w-10 h-10 rounded-full ${f.color} text-white font-bold flex items-center justify-center">${esc(f.name[0])}</div>
                  <div>
                    <p class="text-sm font-semibold text-slate-800">${esc(f.name)}</p>
                    <p class="text-xs text-orange-600 font-medium">you owe ${formatMoney(amt)}</p>
                  </div>
                </div>
                <button type="button" data-friend-nav="${esc(f.id)}" class="text-xs text-teal-600 hover:underline font-medium">View details</button>
              </div>
            `;
          }).join("")}
        </div>

        <div class="p-5">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4 text-right md:text-left">You Are Owed</h3>
          ${owedToYouList.length === 0 ? `
            <p class="text-sm text-slate-400 italic py-4">No one owes you anything right now.</p>
          ` : owedToYouList.map(f => {
            const amt = friendBalances[f.id];
            return `
              <div class="flex items-center justify-between py-3 border-b border-slate-100 last:border-0">
                <div class="flex items-center gap-3">
                  <div class="w-10 h-10 rounded-full ${f.color} text-white font-bold flex items-center justify-center">${esc(f.name[0])}</div>
                  <div>
                    <p class="text-sm font-semibold text-slate-800">${esc(f.name)}</p>
                    <p class="text-xs text-emerald-600 font-medium">owes you ${formatMoney(amt)}</p>
                  </div>
                </div>
                <button type="button" data-friend-nav="${esc(f.id)}" class="text-xs text-teal-600 hover:underline font-medium">View details</button>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <div class="p-5 border-t border-slate-200 bg-slate-50/60">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-xs font-bold uppercase tracking-wider text-slate-500">Your Active Groups</h3>
          <button type="button" id="dash-new-group-btn" class="text-xs font-semibold text-teal-600 hover:text-teal-700">+ Start a new group</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          ${state.groups.map(g => {
            const gBals = SplitwiseStore.computeFriendBalances(g.id);
            const gNet = Object.values(gBals).reduce((a, b) => a + b, 0);
            return `
              <button type="button" data-group-nav="${esc(g.id)}" class="text-left bg-white p-3.5 rounded-lg border border-slate-200 hover:border-teal-400 shadow-sm transition">
                <p class="font-semibold text-sm text-slate-800 truncate">${esc(g.name)}</p>
                <p class="text-xs text-slate-400 mt-0.5">${g.members.length} members</p>
                <p class="text-xs font-bold mt-2 ${gNet > 0 ? "text-emerald-600" : gNet < 0 ? "text-orange-600" : "text-slate-400"}">
                  ${gNet > 0 ? `You are owed ${formatMoney(gNet)}` : gNet < 0 ? `You owe ${formatMoney(Math.abs(gNet))}` : "Settled up"}
                </p>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    `;

    bodyEl.querySelectorAll("[data-friend-nav]").forEach(btn => {
      btn.addEventListener("click", () => selectNav(`friend:${btn.dataset.friendNav}`));
    });
    bodyEl.querySelectorAll("[data-group-nav]").forEach(btn => {
      btn.addEventListener("click", () => selectNav(`group:${btn.dataset.groupNav}`));
    });
    const dashNewGroup = document.getElementById("dash-new-group-btn");
    if (dashNewGroup) dashNewGroup.addEventListener("click", openGroupModal);
    return;
  }

  if (active === "people") {
    titleEl.textContent = "Groups & friends";
    subtitleEl.textContent = "Open a group or view a friend's shared expenses";
    const balances = SplitwiseStore.computeFriendBalances();
    bodyEl.innerHTML = `
      <section class="p-4 border-b border-slate-200"><div class="flex items-center justify-between mb-3"><h2 class="text-sm font-bold text-slate-700">Groups</h2><button id="people-new-group" class="text-xs text-teal-700 font-semibold">+ New group</button></div>
        ${state.groups.length ? state.groups.map(g => `<button data-people-group="${esc(g.id)}" class="w-full text-left p-3 mb-2 rounded-lg border border-slate-200 bg-white"><span class="font-semibold text-sm">${esc(g.name)}</span><span class="block text-xs text-slate-500 mt-1">${g.members.length} members</span></button>`).join("") : `<p class="text-xs text-slate-500">No groups yet. Create your first group.</p>`}
      </section>
      <section class="p-4"><div class="flex items-center justify-between mb-3"><h2 class="text-sm font-bold text-slate-700">Friends</h2><button id="people-invite-friend" class="text-xs text-teal-700 font-semibold">+ Invite to group</button></div>
        ${state.friends.length ? state.friends.map(f => `<button data-people-friend="${esc(f.id)}" class="w-full text-left p-3 mb-2 rounded-lg border border-slate-200 bg-white flex justify-between items-center"><span><span class="font-semibold text-sm">${esc(f.name)}</span><span class="block text-xs text-slate-500 mt-1">${esc(f.email || "")}</span></span><span class="text-xs font-semibold ${balances[f.id] > 0 ? "text-emerald-600" : balances[f.id] < 0 ? "text-orange-600" : "text-slate-400"}">${balances[f.id] > 0 ? `Owes you ${formatMoney(balances[f.id])}` : balances[f.id] < 0 ? `You owe ${formatMoney(Math.abs(balances[f.id]))}` : "Settled"}</span></button>`).join("") : `<p class="text-xs text-slate-500">Friends appear here after they share a group or expense with you.</p>`}
      </section>`;
    bodyEl.querySelectorAll("[data-people-group]").forEach(btn => btn.addEventListener("click", () => selectNav(`group:${btn.dataset.peopleGroup}`)));
    bodyEl.querySelectorAll("[data-people-friend]").forEach(btn => btn.addEventListener("click", () => selectNav(`friend:${btn.dataset.peopleFriend}`)));
    document.getElementById("people-new-group")?.addEventListener("click", openGroupModal);
    document.getElementById("people-invite-friend")?.addEventListener("click", openFriendModal);
    return;
  }

  if (active === "recent") {
    titleEl.textContent = "Recent activity";
    subtitleEl.textContent = "Chronological log of added expenses and settlements";
    bodyEl.innerHTML = `
      <div class="divide-y divide-slate-100">
        ${state.activities.length === 0 ? `<p class="p-6 text-sm text-slate-400">No recent activity yet.</p>` :
          [...state.activities].sort((a, b) => timestampMillis(b.timestamp) - timestampMillis(a.timestamp)).map(act => `
            <div class="p-4 flex items-center justify-between hover:bg-slate-50 transition">
              <div class="flex items-center gap-3">
                <div class="w-9 h-9 rounded-full ${act.type === "settlement" ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"} flex items-center justify-center text-base">
                  ${act.type === "settlement" ? "🤝" : "🧾"}
                </div>
                <div>
                  <p class="text-sm font-medium text-slate-800">${esc(act.text)}</p>
                  <p class="text-xs text-slate-400">${esc(act.timestamp ? relativeTime(act.timestamp) : act.time || "Recently")}</p>
                </div>
              </div>
              <span class="text-sm font-semibold text-slate-700">${formatMoney(act.amount)}</span>
            </div>
          `).join("")
        }
      </div>
    `;
    return;
  }

  let filteredExpenses = [...state.expenses].sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));

  if (active === "all") {
    titleEl.textContent = "All expenses";
    subtitleEl.textContent = `${filteredExpenses.length} recorded transactions • Click any bill to inspect, comment, or edit`;
  } else if (active.startsWith("group:")) {
    const gId = active.split(":")[1];
    const group = state.groups.find(g => g.id === gId);
    titleEl.textContent = group ? group.name : "Group expenses";
    subtitleEl.textContent = group ? `${group.members.length} group members • Click any expense for breakdown & comments` : "";
    filteredExpenses = filteredExpenses.filter(e => e.groupId === gId);
  } else if (active.startsWith("friend:")) {
    const fId = active.split(":")[1];
    const friend = state.friends.find(f => f.id === fId);
    titleEl.textContent = friend ? friend.name : "Friend expenses";
    subtitleEl.textContent = friend ? friend.email : "";
    filteredExpenses = filteredExpenses.filter(e => {
      const s = e.splits || {};
      return e.paidBy === fId || s[fId] !== undefined;
    });
  }

  if (state.searchQuery.trim() !== "") {
    const q = state.searchQuery.trim().toLowerCase();
    filteredExpenses = filteredExpenses.filter(e =>
      (e.description || "").toLowerCase().includes(q) ||
      (e.category && e.category.toLowerCase().includes(q))
    );
  }

  bodyEl.innerHTML = `
    <div class="divide-y divide-slate-200">
      ${filteredExpenses.length === 0 ? `
        <div class="p-10 text-center">
          <p class="text-base font-medium text-slate-600">No expenses found here yet.</p>
          <p class="text-xs text-slate-400 mt-1">Click the orange "Add an expense" button above to split a bill!</p>
        </div>
      ` : filteredExpenses.map(exp => {
        const payerName = SplitwiseStore.getPersonShortName(exp.paidBy);
        const myShare = Number((exp.splits || {})[AuthService.currentUser.uid]) || 0;
        const total = Number(exp.amount) || 0;
        let myNet = 0;
        if (exp.paidBy === AuthService.currentUser.uid) {
          myNet = total - myShare;
        } else {
          myNet = -myShare;
        }

        const groupObj = state.groups.find(g => g.id === exp.groupId);
        const groupLabel = groupObj ? groupObj.name : "Non-group";
        const icon = CATEGORY_ICONS[exp.category] || CATEGORY_ICONS.General;
        const expenseDate = new Date(`${exp.date || todayISO()}T00:00:00`);
        const monthNames = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
        const monthTxt = monthNames[expenseDate.getMonth()] || monthNames[new Date().getMonth()];
        const dayTxt = String(expenseDate.getDate() || new Date().getDate());
        const commentCount = (exp.comments || []).length;

        return `
          <div data-inspect-exp="${esc(exp.id)}" class="expense-row-clickable p-4 flex items-center justify-between hover:bg-teal-50/40 transition gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 text-center flex-shrink-0">
                <p class="text-[10px] font-bold text-slate-400 uppercase leading-none">${monthTxt}</p>
                <p class="text-lg font-bold text-slate-600 leading-tight">${dayTxt}</p>
              </div>
              <div class="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-lg flex-shrink-0">
                ${icon}
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <p class="text-sm font-semibold text-slate-800 truncate">${esc(exp.description)}</p>
                  ${commentCount > 0 ? `<span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-semibold">💬 ${commentCount}</span>` : ""}
                </div>
                <p class="text-xs text-slate-400 truncate">${esc(groupLabel)} • ${esc(exp.category || "General")} • <span class="text-teal-600 font-medium">View/Edit</span></p>
              </div>
            </div>

            <div class="flex items-center gap-4 flex-shrink-0">
              <div class="text-right hidden sm:block">
                <p class="text-[11px] text-slate-400">${esc(payerName)} paid</p>
                <p class="text-sm font-bold text-slate-700">${formatMoney(total)}</p>
              </div>
              <div class="text-right min-w-[105px]">
                ${exp.isSettlement ? `
                  <p class="text-xs font-semibold text-emerald-600">Settlement</p>
                  <p class="text-sm font-bold text-emerald-600">${formatMoney(total)}</p>
                ` : myNet > 0 ? `
                  <p class="text-[11px] text-emerald-600">${esc(AuthService.currentUser.name)} lent</p>
                  <p class="text-sm font-bold text-emerald-600">${formatMoney(myNet)}</p>
                ` : myNet < 0 ? `
                  <p class="text-[11px] text-orange-600">${esc(AuthService.currentUser.name)} borrowed</p>
                  <p class="text-sm font-bold text-orange-600">${formatMoney(Math.abs(myNet))}</p>
                ` : `
                  <p class="text-[11px] text-slate-400">not involved</p>
                  <p class="text-xs text-slate-400">${formatMoney(0)}</p>
                `}
              </div>
              <button type="button" data-del-exp="${esc(exp.id)}" title="Delete expense" class="text-slate-300 hover:text-rose-600 text-sm px-1.5 py-1 rounded">
                ✕
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;

  bodyEl.querySelectorAll("[data-inspect-exp]").forEach(row => {
    row.addEventListener("click", e => {
      if (e.target.closest("[data-del-exp]")) return;
      openExpenseDetailModal(row.dataset.inspectExp);
    });
  });

  bodyEl.querySelectorAll("[data-del-exp]").forEach(btn => {
    btn.addEventListener("click", async e => {
      e.stopPropagation();
      const expId = btn.dataset.delExp;
      const expense = SplitwiseStore.state.expenses.find(x => x.id === expId);
      if (!window.confirm(`Delete "${expense?.description || "this expense"}"? This cannot be undone.`)) return;
      try {
        await DB.removeExpense(expId);
        try {
          await DB.addActivity({
            text: `Deleted '${expense?.description || "expense"}'`,
            type: "delete",
            actorId: AuthService.currentUser.uid,
            description: expense?.description || "expense",
            paidBy: expense?.paidBy || "",
            amount: Number(expense?.amount) || 0,
            groupId: expense?.groupId || null,
            memberIds: expense?.memberIds || [AuthService.currentUser.uid, ...Object.keys(expense?.splits || {})],
            expenseId: expId
          });
        } catch (activityError) { console.error("Delete activity write failed", activityError); }
        renderAll();
        showToast("Expense removed");
      } catch (err) { showToast(err.message || "Could not delete expense", "error"); }
    });
  });
}

function renderRightSidebar() {
  const state = SplitwiseStore.state;
  const active = state.activeNav;
  const container = document.getElementById("right-sidebar-content");
  const isGroupView = active.startsWith("group:");
  const activeGroupId = isGroupView ? active.split(":")[1] : null;
  const simplifiedList = SplitwiseStore.computeSimplifiedDebts(activeGroupId);

  let topSectionHtml = "";

  if (isGroupView) {
    const group = state.groups.find(g => g.id === activeGroupId);
    const nets = SplitwiseStore.computeGroupMemberBalances(activeGroupId);
    if (group) {
      topSectionHtml = `
        <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Group Balances</h3>
        <div class="mb-3 flex flex-wrap gap-2"><button id="manage-group-members" class="text-xs text-teal-700 font-semibold">Add members</button><button id="copy-group-invite" class="text-xs text-teal-700 font-semibold">Invite via link</button><button id="leave-group" class="text-xs text-rose-600 font-semibold">Leave group</button></div>
        <div class="space-y-2.5">
          ${group.members.map(mId => {
            const net = nets[mId] || 0;
            const name = SplitwiseStore.getPersonName(mId, AuthService.currentUser);
            const initials = name[0].toUpperCase();
            return `
              <div class="flex items-center justify-between bg-white p-2.5 rounded-lg border border-slate-200/80">
                <div class="flex items-center gap-2.5 truncate">
                  <div class="w-8 h-8 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">${initials}</div>
                  <div class="truncate">
                    <p class="text-xs font-semibold text-slate-800 truncate">${esc(name)}</p>
                    <p class="text-[11px] font-medium ${net > 0 ? "text-emerald-600" : net < 0 ? "text-orange-600" : "text-slate-400"}">
                      ${net > 0 ? `gets back ${formatMoney(net)}` : net < 0 ? `owes ${formatMoney(Math.abs(net))}` : "settled up"}
                    </p>
                  </div>
                </div>
                ${mId !== AuthService.currentUser.uid ? `<button type="button" data-remove-member="${esc(mId)}" class="text-[10px] text-rose-600">Remove</button>` : ""}
              </div>
            `;
          }).join("")}
        </div>
      `;
    }
  } else {
    const balances = SplitwiseStore.computeFriendBalances();
    topSectionHtml = `
      <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Your Balance Summary</h3>
      <div class="space-y-2">
        ${state.friends.map(f => {
          const bal = balances[f.id] || 0;
          return `
            <div class="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700">${esc(f.name)}</span>
              <span class="text-xs font-bold ${bal > 0 ? "text-emerald-600" : bal < 0 ? "text-orange-600" : "text-slate-400"}">
                ${bal > 0 ? `owes you ${formatMoney(bal)}` : bal < 0 ? `you owe ${formatMoney(Math.abs(bal))}` : "settled up"}
              </span>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  // Step 2: Simplify Debts Interactive Card
  const simplifySectionHtml = `
    <div class="mt-5 p-3.5 rounded-xl bg-white border border-slate-200 shadow-sm">
      <div class="flex items-center justify-between mb-2">
        <div>
          <p class="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <span>⚡</span><span>Simplify Debts</span>
          </p>
          <p class="text-[10px] text-slate-400">Combine bills into minimum transfers</p>
        </div>
        <button type="button" id="toggle-simplify-debts"
          class="px-2.5 py-1 rounded-full text-[11px] font-bold transition ${state.simplifyDebts ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-600"}">
          ${state.simplifyDebts ? "ON" : "OFF"}
        </button>
      </div>

      ${!state.simplifyDebts ? `
        <p class="text-[11px] text-slate-400 italic mt-2">Turn ON to see the fastest way for everyone to settle up.</p>
      ` : simplifiedList.length === 0 ? `
        <p class="text-xs text-emerald-600 font-semibold mt-2">🎉 Everyone is settled up!</p>
      ` : `
        <div class="space-y-2 mt-3 pt-2 border-t border-slate-100">
          ${simplifiedList.map((tx, idx) => {
            const fromName = SplitwiseStore.getPersonShortName(tx.from);
            const toName = SplitwiseStore.getPersonShortName(tx.to);
            const canQuickSettle = tx.from === AuthService.currentUser.uid || tx.to === AuthService.currentUser.uid;
            return `
              <div class="p-2 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                <div class="text-[11px] leading-snug">
                  <span class="font-bold text-slate-800">${esc(fromName)}</span>
                  <span class="text-slate-500"> pays </span>
                  <span class="font-bold text-slate-800">${esc(toName)}</span>
                  <p class="font-extrabold text-teal-700 text-xs mt-0.5">${formatMoney(tx.amount)}</p>
                </div>
                ${canQuickSettle ? `
                  <button type="button" data-quick-settle="${idx}"
                    class="px-2 py-1 rounded bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-bold flex-shrink-0">
                    Settle
                  </button>
                ` : `<span class="text-[10px] text-slate-400">Member tx</span>`}
              </div>
            `;
          }).join("")}
        </div>
      `}
    </div>

  `;

  container.innerHTML = topSectionHtml + simplifySectionHtml;
  const manageMembers = document.getElementById("manage-group-members");
  if (manageMembers) manageMembers.addEventListener("click", () => openMembersModal(activeGroupId));
  const inviteButton = document.getElementById("copy-group-invite");
  if (inviteButton) inviteButton.addEventListener("click", async () => {
    try {
      const group = state.groups.find(g => g.id === activeGroupId);
      const token = await DB.createGroupInvite(group.id, group.name, AuthService.currentUser.uid);
      const inviteUrl = new URL(window.location.href); inviteUrl.search = `?join=${encodeURIComponent(token)}`; inviteUrl.hash = "";
      await navigator.clipboard.writeText(inviteUrl.toString()); showToast("Invite link copied");
    } catch (error) { showToast(error.message || "Could not create invite link", "error"); }
  });
  const leaveBtn = document.getElementById("leave-group");
  if (leaveBtn) leaveBtn.addEventListener("click", async () => { try { await DB.removeGroupMember(activeGroupId, AuthService.currentUser.uid); showToast("You left the group"); } catch (err) { showToast(err.message, "error"); } });
  container.querySelectorAll("[data-remove-member]").forEach(button => button.addEventListener("click", async () => { try { await DB.removeGroupMember(activeGroupId, button.dataset.removeMember); showToast("Member removed"); } catch (err) { showToast(err.message, "error"); } }));

  const toggleBtn = document.getElementById("toggle-simplify-debts");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      SplitwiseStore.state.simplifyDebts = !SplitwiseStore.state.simplifyDebts;
      renderRightSidebar();
      showToast(`Simplify Debts turned ${SplitwiseStore.state.simplifyDebts ? "ON" : "OFF"}`);
    });
  }

  container.querySelectorAll("[data-quick-settle]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tx = simplifiedList[parseInt(btn.dataset.quickSettle, 10)];
      if (!tx) return;
      openSettleModalWithPreset(tx);
    });
  });

}

function openMembersModal(groupId) {
  const group = SplitwiseStore.state.groups.find(g => g.id === groupId); if (!group) return;
  document.getElementById("members-group-id").value = groupId;
  const list = document.getElementById("members-friends-list");
  list.innerHTML = SplitwiseStore.state.friends.map(f => `<label class="flex items-center gap-2 text-sm"><input type="checkbox" class="invite-member-check" value="${esc(f.id)}" ${group.members.includes(f.id) ? "disabled checked" : ""}><span>${esc(f.name)} (${esc(f.email || "")})</span></label>`).join("") || `<p class="text-xs text-slate-500">No known friends yet; invite by email.</p>`;
  document.getElementById("members-modal").classList.remove("hidden");
}

async function handleMembersSubmit(event) {
  event.preventDefault();
  const groupId = document.getElementById("members-group-id").value;
  try {
    const selected = [...document.querySelectorAll(".invite-member-check:checked:not(:disabled)")].map(x => x.value);
    await Promise.all(selected.map(id => DB.addGroupMember(groupId, id)));
    const email = document.getElementById("member-invite-email").value.trim().toLowerCase();
    if (email) {
      const user = await DB.findUserByEmail(email);
      if (user) await DB.addGroupMember(groupId, user.id);
      else await DB.addPendingEmail(groupId, email);
    }
    document.getElementById("members-modal").classList.add("hidden");
    showToast(email ? "Member added or invitation saved" : "Members added");
  } catch (error) { showToast(error.message || "Could not add members", "error"); }
}

// --- Step 2: Expense Detail, Edit & Comments Modal ---
function openExpenseDetailModal(expId) {
  const exp = SplitwiseStore.state.expenses.find(e => e.id === expId);
  if (!exp) return;
  inspectedExpenseId = expId;

  const group = SplitwiseStore.state.groups.find(g => g.id === exp.groupId);
  const payerName = SplitwiseStore.getPersonName(exp.paidBy, AuthService.currentUser);
  const icon = CATEGORY_ICONS[exp.category] || CATEGORY_ICONS.General;

  document.getElementById("detail-exp-icon").textContent = icon;
  document.getElementById("detail-exp-title").textContent = exp.description;
  document.getElementById("detail-exp-amount").textContent = formatMoney(exp.amount);
  document.getElementById("detail-exp-meta").textContent = `${group ? group.name : "Group"} • ${exp.date} • Paid by ${payerName}`;

  const splitsListEl = document.getElementById("detail-exp-splits");
  splitsListEl.innerHTML = Object.entries(exp.splits || {}).map(([mId, share]) => {
    const memberName = SplitwiseStore.getPersonName(mId, AuthService.currentUser);
    const isPayer = mId === exp.paidBy;
    return `
      <div class="flex items-center justify-between py-1.5 px-3 bg-slate-50 rounded border border-slate-200 text-xs">
        <span class="font-medium text-slate-700">${esc(memberName)}</span>
        <span class="font-bold ${isPayer ? "text-emerald-600" : "text-orange-600"}">
          ${isPayer ? `paid ${formatMoney(exp.amount)} (share ${formatMoney(share)})` : `owes ${formatMoney(share)}`}
        </span>
      </div>
    `;
  }).join("");

  renderExpenseComments(exp);
  document.getElementById("expense-detail-modal").classList.remove("hidden");
}

function renderExpenseComments(exp) {
  const commentsEl = document.getElementById("detail-exp-comments-list");
  if (!Array.isArray(exp.comments)) exp.comments = [];

  if (exp.comments.length === 0) {
    commentsEl.innerHTML = `<p class="text-xs text-slate-400 italic">No notes or comments yet. Add a note below!</p>`;
  } else {
    commentsEl.innerHTML = exp.comments.map(c => `
      <div class="p-2.5 rounded-lg bg-slate-100 text-xs">
        <div class="flex items-center justify-between mb-0.5">
          <span class="font-bold text-slate-800">${esc(c.author)}</span>
          <span class="text-[10px] text-slate-400">${esc(c.time)}</span>
        </div>
        <p class="text-slate-700">${esc(c.text)}</p>
      </div>
    `).join("");
  }
}

function closeExpenseDetailModal() {
  document.getElementById("expense-detail-modal").classList.add("hidden");
  inspectedExpenseId = null;
}

async function handleAddExpenseComment(e) {
  e.preventDefault();
  if (!inspectedExpenseId) return;
  const exp = SplitwiseStore.state.expenses.find(x => x.id === inspectedExpenseId);
  if (!exp) return;

  const input = document.getElementById("detail-comment-input");
  const text = input.value.trim();
  if (!text) return;

  const comments = Array.isArray(exp.comments) ? [...exp.comments] : [];
  comments.push({
    id: "c_" + Date.now(),
    author: AuthService.currentUser ? AuthService.currentUser.name : "You",
    text: text,
    time: "Just now"
  });

  try {
    await DB.updateExpense(exp.id, { comments });
    exp.comments = comments;
    input.value = "";
    renderExpenseComments(exp);
    renderAll();
    showToast("Note added to expense");
  } catch (err) { showToast(err.message || "Could not save comment", "error"); }
}

function handleEditInspectedExpense() {
  if (!inspectedExpenseId) return;
  const exp = SplitwiseStore.state.expenses.find(x => x.id === inspectedExpenseId);
  if (!exp) return;
  closeExpenseDetailModal();
  openExpenseModal(exp);
}

// --- Add / Edit Expense Modal Logic ---
function openExpenseModal(expenseToEdit = null) {
  const modal = document.getElementById("expense-modal");
  const modalHeaderTitle = document.getElementById("expense-modal-title");
  const groupSelect = document.getElementById("exp-group-select");
  const state = SplitwiseStore.state;

  if (!state.groups.length) {
    showToast("Create a group before adding an expense", "error");
    openGroupModal();
    return;
  }

  groupSelect.innerHTML = state.groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("");
  editingExpenseSplits = expenseToEdit?.splits || null;

  if (expenseToEdit && expenseToEdit.id) {
    editingExpenseId = expenseToEdit.id;
    modalHeaderTitle.textContent = "Edit expense";
    groupSelect.value = expenseToEdit.groupId || state.groups[0].id;
    document.getElementById("exp-desc-input").value = expenseToEdit.description;
    document.getElementById("exp-amount-input").value = expenseToEdit.amount;
    document.getElementById("exp-date-input").value = expenseToEdit.date || todayISO();
    document.getElementById("exp-category-select").value = expenseToEdit.category || "Dining";
    currentSplitType = expenseToEdit.splitType || "equal";
    updateExpenseModalMembers(expenseToEdit.paidBy);
  } else {
    editingExpenseId = null;
    modalHeaderTitle.textContent = "Add an expense";
    if (state.activeNav.startsWith("group:")) {
      groupSelect.value = state.activeNav.split(":")[1];
    } else {
      groupSelect.value = state.groups[0].id;
    }
    document.getElementById("exp-desc-input").value = "";
    document.getElementById("exp-amount-input").value = "";
    document.getElementById("exp-date-input").value = todayISO();
    currentSplitType = "equal";
    updateExpenseModalMembers(AuthService.currentUser.uid);
  }

  modal.classList.remove("hidden");
}

function closeExpenseModal() {
  document.getElementById("expense-modal").classList.add("hidden");
  editingExpenseId = null;
  editingExpenseSplits = null;
}

function updateExpenseModalMembers(preferredPayer = null) {
  const groupId = document.getElementById("exp-group-select").value;
  const members = getExpenseMembers();
  const payerSelect = document.getElementById("exp-payer-select");
  const currentPayer = preferredPayer || payerSelect.value || AuthService.currentUser.uid;

  payerSelect.innerHTML = members.map(mId => {
    const label = SplitwiseStore.getPersonName(mId, AuthService.currentUser);
    return `<option value="${esc(mId)}">${esc(label)}</option>`;
  }).join("");

  if (members.includes(currentPayer)) {
    payerSelect.value = currentPayer;
  }

  renderSplitMemberInputs();
}

function renderSplitMemberInputs() {
  const members = getExpenseMembers();
  const amount = parseFloat(document.getElementById("exp-amount-input").value) || 0;
  const container = document.getElementById("exp-split-members-list");

  ["equal", "exact", "percent"].forEach(t => {
    const btn = document.getElementById(`split-tab-${t}`);
    if (btn) {
      if (t === currentSplitType) {
        btn.className = "flex-1 py-1.5 text-xs font-bold rounded-md bg-teal-600 text-white shadow-sm";
      } else {
        btn.className = "flex-1 py-1.5 text-xs font-semibold rounded-md text-slate-600 hover:bg-slate-200";
      }
    }
  });

  const count = members.length || 1;
  const equalShares = calculateEqualShares(amount, members);
  const equalPct = Math.round((100 / count) * 10) / 10;

  container.innerHTML = members.map(mId => {
    const name = SplitwiseStore.getPersonName(mId, AuthService.currentUser);
    const checked = editingExpenseSplits ? Object.hasOwn(editingExpenseSplits, mId) : true;
    const share = editingExpenseSplits ? (editingExpenseSplits[mId] ?? 0) : (equalShares[mId] ?? 0);
    if (currentSplitType === "equal") {
      return `
        <div class="flex items-center justify-between py-1.5 px-2.5 bg-slate-50 rounded border border-slate-200 text-xs">
          <label class="flex items-center gap-2 font-medium text-slate-700">
            <input type="checkbox" class="exp-member-check accent-teal-600" data-member-id="${esc(mId)}" ${checked ? "checked" : ""} />
            <span>${esc(name)}</span>
          </label>
          <span class="font-bold text-slate-700">${formatMoney(equalShares[mId] || 0)}</span>
        </div>
      `;
    } else if (currentSplitType === "exact") {
      return `
        <div class="flex items-center justify-between py-1.5 px-2.5 bg-slate-50 rounded border border-slate-200 text-xs">
          <span class="font-medium text-slate-700">${esc(name)}</span>
          <div class="flex items-center gap-1">
            <span class="text-slate-400">${SplitwiseStore.state.currency}</span>
            <input type="number" step="0.01" min="0" data-exact-member="${esc(mId)}" value="${share}" class="w-24 px-2 py-1 border border-slate-300 rounded text-right font-semibold" />
          </div>
        </div>
      `;
    } else {
      return `
        <div class="flex items-center justify-between py-1.5 px-2.5 bg-slate-50 rounded border border-slate-200 text-xs">
          <span class="font-medium text-slate-700">${esc(name)}</span>
          <div class="flex items-center gap-1">
            <input type="number" step="any" min="0" max="100" data-pct-member="${esc(mId)}" value="${amount > 0 ? ((share / amount) * 100).toFixed(4) : equalPct}" class="w-20 px-2 py-1 border border-slate-300 rounded text-right font-semibold" />
            <span class="text-slate-400">%</span>
          </div>
        </div>
      `;
    }
  }).join("");
}

async function handleSaveExpense(e) {
  e.preventDefault();
  const desc = document.getElementById("exp-desc-input").value.trim();
  const amount = parseFloat(document.getElementById("exp-amount-input").value);
  const groupId = document.getElementById("exp-group-select").value;
  const paidBy = document.getElementById("exp-payer-select").value;
  const category = document.getElementById("exp-category-select").value;
  const date = document.getElementById("exp-date-input").value || todayISO();

  if (!desc) {
    showToast("Please enter an expense description", "error");
    return;
  }
  if (!Number.isFinite(amount) || amount < 0.01 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    showToast("Enter a valid amount in rupees and paise", "error");
    return;
  }

  const group = SplitwiseStore.state.groups.find(g => g.id === groupId);
  const members = getExpenseMembers();
  if (!group) { showToast("Select a group for this expense", "error"); return; }
  if (!members.includes(paidBy)) { showToast("Choose a payer in this split", "error"); return; }
  const splits = {};

  if (currentSplitType === "equal") {
    const checked = Array.from(document.querySelectorAll(".exp-member-check:checked")).map(el => el.dataset.memberId);
    if (checked.length === 0) {
      showToast("Select at least one person to split with", "error");
      return;
    }
    Object.assign(splits, calculateEqualShares(amount, checked));
  } else if (currentSplitType === "exact") {
    const inputs = Array.from(document.querySelectorAll("[data-exact-member]"));
    inputs.forEach(inp => {
      const value = Number(inp.value);
      if (!Number.isFinite(value) || value < 0) return;
      splits[inp.dataset.exactMember] = Math.round(value * 100) / 100;
    });
    if (Object.keys(splits).length !== inputs.length || Math.round(Object.values(splits).reduce((a, b) => a + b, 0) * 100) !== Math.round(amount * 100)) {
      showToast("Exact shares must add up to the expense total", "error"); return;
    }
  } else {
    const entries = [];
    let valid = true;
    document.querySelectorAll("[data-pct-member]").forEach(inp => {
      const pct = Number(inp.value);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) valid = false;
      else entries.push([inp.dataset.pctMember, pct]);
    });
    const percentTotal = entries.reduce((sum, [, pct]) => sum + pct, 0);
    if (!valid || Math.abs(percentTotal - 100) > 0.001) { showToast("Percentages must add up to 100%", "error"); return; }
    Object.assign(splits, allocatePercentShares(amount, entries));
  }
  if (Math.round(Object.values(splits).reduce((sum, value) => sum + value, 0) * 100) !== Math.round(amount * 100)) { showToast("Split shares must equal the expense total", "error"); return; }

  const persistedGroupId = groupId;
  const memberIds = group.members;

  if (editingExpenseId) {
    const existing = SplitwiseStore.state.expenses.find(x => x.id === editingExpenseId);
    if (!existing) { showToast("This expense is no longer available", "error"); return; }
    try { await DB.updateExpense(existing.id, { description: desc, amount, date, category, groupId: persistedGroupId, paidBy, splitType: currentSplitType, splits, memberIds }); }
    catch (error) { showToast(error.message || "Could not update expense", "error"); return; }
    try {
      await DB.addActivity({ text: `Updated '${desc}'`, type: "edit", actorId: AuthService.currentUser.uid, description: desc, paidBy, amount, groupId: persistedGroupId, memberIds, expenseId: existing.id });
    } catch (error) { console.error("Edit activity write failed", error); }
    closeExpenseModal();
    renderAll();
    showToast(`Updated "${desc}"`);
    return;
  }

  const newExp = {
    description: desc,
    amount: amount,
    date: date,
    category: category,
    groupId: persistedGroupId,
    paidBy: paidBy,
    splitType: currentSplitType,
    splits: splits,
    comments: [],
    isSettlement: false,
    createdBy: AuthService.currentUser.uid,
    memberIds
  };
  let expenseRef;
  try { expenseRef = await DB.createExpense(newExp); }
  catch (error) { showToast(error.message || "Could not save expense", "error"); return; }
  let activitySaved = true;
  try {
    await DB.addActivity({
      text: `Added '${desc}'${group ? ` in ${group.name}` : ""}`,
      time: "Just now",
      amount: amount,
      type: "expense", actorId: AuthService.currentUser.uid, description: desc, paidBy, groupId: persistedGroupId, memberIds, expenseId: expenseRef.id
    });
  } catch (error) { activitySaved = false; console.error("Expense activity write failed", error); }
  closeExpenseModal();
  renderAll();
  showToast(activitySaved ? `Added "${desc}" (${formatMoney(amount)})` : `Expense saved; activity update failed` , activitySaved ? "success" : "error");
}

// --- Settle Up Modal Logic ---
function openSettleModal(preset = null) {
  const modal = document.getElementById("settle-modal");
  const friendSelect = document.getElementById("settle-friend-select");
  const groupSelect = document.getElementById("settle-group-select");
  const state = SplitwiseStore.state;
  const activeGroupId = state.activeNav.startsWith("group:") ? state.activeNav.slice(6) : null;
  if (!activeGroupId) { showToast("Open a group to settle up", "error"); return; }
  const activeGroup = state.groups.find(g => g.id === activeGroupId);
  const uid = AuthService.currentUser.uid, currentName = AuthService.currentUser.name || "You";
  let options;
  if (state.simplifyDebts) {
    options = SplitwiseStore.computeSimplifiedDebts(activeGroupId)
      .filter(tx => tx.from === uid || tx.to === uid)
      .map(tx => {
        const direction = tx.from === uid ? "i_pay" : "they_pay";
        const friendId = direction === "i_pay" ? tx.to : tx.from;
        return { friendId, direction, amount: tx.amount, name: SplitwiseStore.getPersonName(friendId, AuthService.currentUser) };
      });
  } else {
    const breakdown = SplitwiseStore.computeGroupOwingBreakdown(activeGroupId);
    options = Object.entries(breakdown[uid] || {}).map(([friendId, amount]) => ({ friendId, direction: "i_pay", amount, name: SplitwiseStore.getPersonName(friendId, AuthService.currentUser) }));
    Object.entries(breakdown).forEach(([debtorId, creditors]) => {
      if (debtorId !== uid && creditors[uid] > 0) options.push({ friendId: debtorId, direction: "they_pay", amount: creditors[uid], name: SplitwiseStore.getPersonName(debtorId, AuthService.currentUser) });
    });
  }
  if (preset && preset.groupId === activeGroupId) {
    const direction = preset.from === uid ? "i_pay" : "they_pay";
    const friendId = direction === "i_pay" ? preset.to : preset.from;
    let option = options.find(item => item.friendId === friendId && item.direction === direction);
    if (!option && activeGroup?.members.includes(friendId)) {
      option = { friendId, direction, name: SplitwiseStore.getPersonName(friendId, AuthService.currentUser), amount: Number(preset.amount) || 0 };
      options.push(option);
    } else if (option && Number(preset.amount) > 0) option.amount = Number(preset.amount);
  }
  if (!options.length) { showToast("There are no outstanding balances to settle in this group", "error"); return; }

  options.sort((a,b) => b.amount-a.amount);
  friendSelect.innerHTML = options.map(item => {
    const summary = item.direction === "i_pay" ? `${currentName} owes ${item.name}` : `${item.name} owes ${currentName}`;
    return `<option value="${esc(item.friendId)}" data-direction="${item.direction}" data-amount="${item.amount}">${esc(summary)} · ${formatMoney(item.amount)}</option>`;
  }).join("");

  groupSelect.innerHTML = `<option value="${esc(activeGroupId)}">${esc(activeGroup?.name||"Group")}</option>`;
  groupSelect.value = activeGroupId;
  const preferredFriend = preset ? (preset.from === uid ? preset.to : preset.from) : null;
  if (preferredFriend && options.some(item => item.friendId === preferredFriend)) friendSelect.value = preferredFriend;
  const chosen = friendSelect.selectedOptions[0];
  const amountInput = document.getElementById("settle-amount-input");
  amountInput.value = Number(chosen.dataset.amount).toFixed(2);
  amountInput.max = chosen.dataset.amount;
  document.getElementById("settle-balance-hint").textContent = state.simplifyDebts
    ? "Showing suggested payments with simplified group balances. You can record a partial payment."
    : "Choose a person to see the amount currently owed. You can record a partial payment.";

  modal.classList.remove("hidden");
}

function openSettleModalWithPreset(tx) {
  openSettleModal(tx);
}

function closeSettleModal() {
  document.getElementById("settle-modal").classList.add("hidden");
}

async function handleSaveSettlement(e) {
  e.preventDefault();
  const friendId = document.getElementById("settle-friend-select").value;
  const selectedGroupId = document.getElementById("settle-group-select").value;
  const selectedOption = document.getElementById("settle-friend-select").selectedOptions[0];
  const direction = selectedOption?.dataset.direction;
  const amount = parseFloat(document.getElementById("settle-amount-input").value);

  if (!Number.isFinite(amount) || amount < 0.01 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    showToast("Enter a valid amount in rupees and paise", "error");
    return;
  }
  if (!selectedOption || amount > Number(selectedOption.dataset.amount) + 0.000001) { showToast("Payment cannot exceed the outstanding amount", "error"); return; }

  const friend = SplitwiseStore.state.friends.find(f => f.id === friendId);
  if (!friend) { showToast("Add a friend before recording a settlement", "error"); return; }
  const selectedGroup = SplitwiseStore.state.groups.find(g => g.id === selectedGroupId);
  if (!selectedGroup || !selectedGroup.members.includes(friendId)) { showToast("Choose a friend who belongs to this group", "error"); return; }
  const friendName = friend ? friend.name : "Friend";
  const paidBy = direction === "i_pay" ? AuthService.currentUser.uid : friendId;
  const recipient = direction === "i_pay" ? friendId : AuthService.currentUser.uid;

  const settlementExp = {
    description: direction === "i_pay" ? `${AuthService.currentUser.name} paid ${friendName}` : `${friendName} paid ${AuthService.currentUser.name}`,
    amount: amount,
    date: todayISO(),
    category: "Settlement",
    groupId: selectedGroupId,
    paidBy: paidBy,
    splitType: "exact",
    splits: { [recipient]: amount },
    comments: [],
    isSettlement: true,
    createdBy: AuthService.currentUser.uid,
  };

  settlementExp.memberIds = SplitwiseStore.state.groups.find(g => g.id === settlementExp.groupId)?.members || [AuthService.currentUser.uid, friendId];
  try {
    const settlementRef = await DB.createExpense(settlementExp);
    let activitySaved = true;
    try { await DB.addActivity({
      text: settlementExp.description,
      time: "Just now",
      amount: amount,
      actorId: AuthService.currentUser.uid,
      description: settlementExp.description,
      paidBy: settlementExp.paidBy,
      recipientId: recipient,
      type: "settlement", groupId: settlementExp.groupId, memberIds: settlementExp.memberIds, expenseId: settlementRef.id
    }); } catch (error) { activitySaved = false; console.error("Settlement activity write failed", error); }
    closeSettleModal();
    renderAll();
    showToast(activitySaved ? `Recorded payment of ${formatMoney(amount)}` : "Payment saved; activity history update failed", activitySaved ? "success" : "error");
  } catch (err) { showToast(err.message || "Could not save settlement", "error"); return; }
}

// --- Add Group & Add Friend Modals ---
function openGroupModal() {
  const checklist = document.getElementById("new-group-members-checklist");
  checklist.innerHTML = SplitwiseStore.state.friends.map(f => `
    <label class="flex items-center gap-2 text-xs font-medium text-slate-700 p-1.5 rounded bg-slate-50 border border-slate-200">
      <input type="checkbox" class="new-group-friend-check accent-teal-600" value="${esc(f.id)}" checked />
      <span>${esc(f.name)}${f.email ? ` (${esc(f.email)})` : ""}</span>
    </label>
  `).join("");
  document.getElementById("new-group-name").value = "";
  document.getElementById("group-modal").classList.remove("hidden");
}

function closeGroupModal() {
  document.getElementById("group-modal").classList.add("hidden");
}

async function handleSaveGroup(e) {
  e.preventDefault();
  const name = document.getElementById("new-group-name").value.trim();
  const type = document.getElementById("new-group-type").value;
  if (!name) {
    showToast("Please enter a group name", "error");
    return;
  }
  const selectedFriends = Array.from(document.querySelectorAll(".new-group-friend-check:checked")).map(c => c.value);
  const memberIds = [AuthService.currentUser.uid, ...selectedFriends];
  const newGroup = {
    name: name,
    type: type,
    members: memberIds, memberIds, createdBy: AuthService.currentUser.uid, pendingEmails: []
  };
  let savedGroup;
  try { savedGroup = await DB.createGroup(newGroup); }
  catch (error) { showToast(error.message || "Could not create group", "error"); return; }
  SplitwiseStore.state.activeNav = `group:${savedGroup.id}`;
  closeGroupModal();
  renderAll();
  try {
    await DB.createGroupInvite(savedGroup.id, name, AuthService.currentUser.uid);
    showToast(`Created group "${name}"`);
  } catch (error) {
    showToast(`Group created; invite link could not be created: ${error.message || "check Firestore rules"}`, "error");
  }
}

function openFriendModal() {
  document.getElementById("new-friend-email").value = "";
  const groupSelect = document.getElementById("invite-group-select");
  groupSelect.innerHTML = SplitwiseStore.state.groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("");
  const activeGroupId = SplitwiseStore.state.activeNav.startsWith("group:") ? SplitwiseStore.state.activeNav.slice(6) : null;
  if (activeGroupId) groupSelect.value = activeGroupId;
  document.getElementById("friend-modal").classList.remove("hidden");
}

function closeFriendModal() {
  document.getElementById("friend-modal").classList.add("hidden");
}

async function handleSaveFriend(e) {
  e.preventDefault();
  const email = document.getElementById("new-friend-email").value.trim().toLowerCase();
  const groupId = document.getElementById("invite-group-select").value;
  if (!groupId) {
    showToast("Open a group first, then invite someone by email", "error");
    return;
  }
  if (!email) { showToast("Enter an email address", "error"); return; }
  try {
    const user = await DB.findUserByEmail(email);
    if (user) await DB.addGroupMember(groupId, user.id);
    else await DB.addPendingEmail(groupId, email);
    closeFriendModal();
    showToast(user ? "Member added" : "Invitation saved for when they sign in");
  } catch (error) { showToast(error.message || "Could not invite member", "error"); }
}

// Initialize Everything on DOM Load
window.addEventListener("DOMContentLoaded", () => {
  SplitwiseStore.init();
  AuthService.init(() => {
    renderAll();
  });

  // Main navigation
  document.getElementById("nav-dashboard").addEventListener("click", () => selectNav("groups"));
  document.getElementById("nav-recent").addEventListener("click", () => selectNav("activity"));
  document.getElementById("nav-all").addEventListener("click", () => selectNav("friends"));
  document.getElementById("nav-account").addEventListener("click", () => selectNav("account"));
  document.getElementById("brand-logo-btn").addEventListener("click", () => selectNav("groups"));
  document.getElementById("top-user-avatar").addEventListener("click", () => selectNav("account"));

  // Mobile Bottom Nav
  document.getElementById("mob-nav-groups").addEventListener("click", () => selectNav("groups"));
  document.getElementById("mob-nav-friends").addEventListener("click", () => selectNav("friends"));
  document.getElementById("mob-nav-activity").addEventListener("click", () => selectNav("activity"));
  document.getElementById("mob-nav-account").addEventListener("click", () => selectNav("account"));

  // Primary Action Buttons
  document.getElementById("open-expense-modal-btn").addEventListener("click", () => openExpenseModal(null));
  document.getElementById("close-expense-modal-btn").addEventListener("click", closeExpenseModal);
  document.getElementById("cancel-expense-modal-btn").addEventListener("click", closeExpenseModal);
  document.getElementById("expense-form").addEventListener("submit", handleSaveExpense);

  document.getElementById("exp-group-select").addEventListener("change", () => updateExpenseModalMembers());
  document.getElementById("exp-amount-input").addEventListener("input", renderSplitMemberInputs);

  ["equal", "exact", "percent"].forEach(t => {
    document.getElementById(`split-tab-${t}`).addEventListener("click", () => {
      currentSplitType = t;
      renderSplitMemberInputs();
    });
  });

  // Expense Detail / Edit / Comments Modal
  document.getElementById("close-expense-detail-btn").addEventListener("click", closeExpenseDetailModal);
  document.getElementById("edit-this-expense-btn").addEventListener("click", handleEditInspectedExpense);
  document.getElementById("detail-comment-form").addEventListener("submit", handleAddExpenseComment);

  // Settle Up Modal
  document.getElementById("open-settle-modal-btn").addEventListener("click", openSettleModal);
  document.getElementById("close-settle-modal-btn").addEventListener("click", closeSettleModal);
  document.getElementById("cancel-settle-modal-btn").addEventListener("click", closeSettleModal);
  document.getElementById("settle-form").addEventListener("submit", handleSaveSettlement);
  document.getElementById("settle-friend-select").addEventListener("change", e => {
    const option = e.target.selectedOptions[0];
    if (!option) return;
    const amountInput = document.getElementById("settle-amount-input");
    amountInput.value = Number(option.dataset.amount).toFixed(2);
    amountInput.max = option.dataset.amount;
  });

  // Group & Friend Modals
  document.getElementById("open-group-modal-btn").addEventListener("click", openGroupModal);
  document.getElementById("close-group-modal-btn").addEventListener("click", closeGroupModal);
  document.getElementById("group-form").addEventListener("submit", handleSaveGroup);
  document.getElementById("members-form").addEventListener("submit", handleMembersSubmit);
  document.getElementById("close-members-modal").addEventListener("click", () => document.getElementById("members-modal").classList.add("hidden"));

  document.getElementById("open-friend-modal-btn").addEventListener("click", openFriendModal);
  document.getElementById("close-friend-modal-btn").addEventListener("click", closeFriendModal);
  document.getElementById("friend-form").addEventListener("submit", handleSaveFriend);

  // VS Code Setup Guide Modal

  // Search group expenses
  document.getElementById("expense-search-input").addEventListener("input", e => {
    SplitwiseStore.state.searchQuery = e.target.value;
    renderAll();
  });

  // Google Sign Out
  document.getElementById("sign-out-google-btn").addEventListener("click", async () => {
    await AuthService.signOut();
    showToast("Signed out");
  });

  // Google Sign-In Button (real Firebase popup)
  document.getElementById("google-signin-btn").addEventListener("click", () => {
    AuthService.signInWithGoogle();
  });

  if (window.__SPLITWISE_DEV__ && "serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations().then(registrations => registrations.forEach(registration => registration.unregister()));
  } else if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./service-worker.js").then(registration => registration.update()).catch(error => console.error("Service worker update check failed", error));
  }
});
