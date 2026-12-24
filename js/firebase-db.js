import { app } from "./firebase-init.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, onSnapshot, getDocs, serverTimestamp, arrayUnion, arrayRemove, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
export async function saveUserProfile(user) {
  const ref=doc(db,"users",user.uid), email=(user.email||"").toLowerCase();
  await setDoc(ref,{name:user.displayName||(email||"User").split("@")[0],email:user.email||"",emailLower:email,photo:user.photoURL||"",photoURL:user.photoURL||"",lastLoginAt:serverTimestamp()},{merge:true});
  // Attach this account to groups where an inviter recorded its email before registration.
  const groups=await getDocs(query(collection(db,"groups"),where("pendingEmails","array-contains",email)));
  await Promise.all(groups.docs.map(s=>updateDoc(s.ref,{memberIds:arrayUnion(user.uid),pendingEmails:arrayRemove(email)})));
}
export function watchUserData(uid, onChange, onError=console.error) {
  const state={groups:[],expenses:[],activities:[],friends:[]}; const stops=[]; const groupStops=new Map();let publishRevision=0,disposed=false;
  const groupExpenses=new Map(),groupActivity=new Map();
  const publishGroupData=()=>{state.expenses=[...groupExpenses.values()].flat();state.activities=[...groupActivity.values()].flat();publish().catch(onError);};
  const publish=async()=>{
    const revision=++publishRevision;
    const testMembers=new Map(state.groups.flatMap(g=>g.testMembers||[]).map(member=>[member.id,member]));
    const ids=[...new Set([...state.groups.flatMap(g=>g.memberIds||g.members||[]),...state.expenses.flatMap(e=>e.memberIds||[])])].filter(id=>id!==uid&&!testMembers.has(id));
    const friends=await Promise.all(ids.map(async id=>{try{const s=await getDoc(doc(db,"users",id));return s.exists()?{id,...s.data(),color:"bg-teal-500"}:{id,name:"Member",email:"",color:"bg-teal-500"};}catch{return {id,name:"Member",email:"",color:"bg-teal-500"};}}));
    if(disposed||revision!==publishRevision)return;
    state.friends=friends;
    onChange(state);
  };
  const decode=(snap,name)=>snap.docs.map(d=>{const x={...d.data(),id:d.id};if(name==="activity"){x.amount=Number(x.amount)||0;x.type=x.type||"expense";}return x;});
  const syncGroupListeners=()=>{
    const ids=new Set(state.groups.map(g=>g.id));
    for(const [id,stop] of groupStops){if(!ids.has(id)){stop();groupStops.delete(id);groupExpenses.delete(id);groupActivity.delete(id);}}
    for(const groupId of ids){if(groupStops.has(groupId))continue;
      const stopExpenses=onSnapshot(query(collection(db,"expenses"),where("groupId","==",groupId),where("memberIds","array-contains",uid)),s=>{groupExpenses.set(groupId,decode(s,"expenses"));publishGroupData();},onError);
      const stopActivity=onSnapshot(query(collection(db,"activity"),where("groupId","==",groupId),where("memberIds","array-contains",uid)),s=>{groupActivity.set(groupId,decode(s,"activity"));publishGroupData();},onError);
      groupStops.set(groupId,()=>{stopExpenses();stopActivity();});
    }
    publishGroupData();
  };
  stops.push(onSnapshot(query(collection(db,"groups"),where("memberIds","array-contains",uid)),s=>{state.groups=decode(s,"groups").map(g=>({...g,members:g.memberIds||g.members||[],testMembers:Array.isArray(g.testMembers)?g.testMembers:[]}));syncGroupListeners();},onError));
  return ()=>{disposed=true;stops.forEach(stop=>stop());groupStops.forEach(stop=>stop());};
}
export const createGroup=(data)=>addDoc(collection(db,"groups"),{...data,createdAt:serverTimestamp()});
export async function createGroupInvite(groupId,groupName,createdBy){
  const group=await getDoc(doc(db,"groups",groupId));
  if(!group.exists()) throw new Error("Group no longer exists");
  const existing=group.data().inviteToken;
  if(existing){const invite=await getDoc(doc(db,"invites",existing));if(invite.exists())return existing;}
  const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);const token=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  await setDoc(doc(db,"invites",token),{groupId,groupName,createdBy,createdAt:serverTimestamp()});
  await updateDoc(doc(db,"groups",groupId),{inviteToken:token});
  return token;
}
export async function joinGroupWithInvite(token,uid){
  const invite=await getDoc(doc(db,"invites",token));
  if(!invite.exists())throw new Error("This invite link is invalid or expired");
  const {groupId}=invite.data();
  await updateDoc(doc(db,"groups",groupId),{memberIds:arrayUnion(uid),lastJoinToken:token});
  return groupId;
}
export const createExpense=(data)=>addDoc(collection(db,"expenses"),{...data,createdAt:serverTimestamp()});
export const updateExpense=(id,data)=>updateDoc(doc(db,"expenses",id),data);
export const removeExpense=(id)=>deleteDoc(doc(db,"expenses",id));
export const addActivity=(data)=>addDoc(collection(db,"activity"),{...data,actorId:data.actorId||window.AuthService?.currentUser?.uid,timestamp:serverTimestamp()});
export async function findUserByEmail(email){const s=await getDocs(query(collection(db,"users"),where("emailLower","==",email.toLowerCase())));return s.empty?null:{id:s.docs[0].id,...s.docs[0].data()};}
export const addGroupMember=(id,uid)=>updateDoc(doc(db,"groups",id),{memberIds:arrayUnion(uid)});
export const removeGroupMember=(id,uid)=>updateDoc(doc(db,"groups",id),{memberIds:arrayRemove(uid)});
export const addPendingEmail=(id,email)=>updateDoc(doc(db,"groups",id),{pendingEmails:arrayUnion(email.toLowerCase())});
export async function deleteGroup(groupId,uid){
  const groupRef=doc(db,"groups",groupId),groupSnap=await getDoc(groupRef);
  if(!groupSnap.exists())throw new Error("This group no longer exists");
  if(groupSnap.data().createdBy!==uid)throw new Error("Only the group creator can delete this group");
  const [expenses,activities]=await Promise.all([
    getDocs(query(collection(db,"expenses"),where("groupId","==",groupId),where("memberIds","array-contains",uid))),
    getDocs(query(collection(db,"activity"),where("groupId","==",groupId),where("memberIds","array-contains",uid)))
  ]);
  const refs=[...expenses.docs.map(s=>s.ref),...activities.docs.map(s=>s.ref)];
  const token=groupSnap.data().inviteToken;
  if(token){const inviteRef=doc(db,"invites",token);if((await getDoc(inviteRef)).exists())refs.push(inviteRef);}
  refs.push(groupRef);
  for(let i=0;i<refs.length;i+=450){const batch=writeBatch(db);refs.slice(i,i+450).forEach(ref=>batch.delete(ref));await batch.commit();}
}
window.DB={db,watchUserData,createGroup,createGroupInvite,joinGroupWithInvite,createExpense,updateExpense,removeExpense,addActivity,findUserByEmail,addGroupMember,removeGroupMember,addPendingEmail,deleteGroup};
