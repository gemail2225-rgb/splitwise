// js/firebase-auth.js
// Real Google Sign-In using Firebase Authentication + saves the user profile in Firestore

import { app } from "./firebase-init.js";
import { saveUserProfile } from "./firebase-db.js";
import { watchUserData } from "./firebase-db.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, updateProfile,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const auth = getAuth(app);
const provider = new GoogleAuthProvider();

window.AuthService = {
  currentUser: null,
  stopWatching: null,
  inviteAttempted: null,
  auth,

  init(onUserChange) {
    this.onUserChange = onUserChange;
    const inviteToken = new URLSearchParams(window.location.search).get("join");
    const inviteMessage = document.getElementById("invite-signin-message");
    if (inviteToken && inviteMessage) inviteMessage.textContent = "Sign in with Google to join this group.";
    onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        Object.assign(window.SplitwiseStore.state, { activeNav: "groups", groupDetailTab: "expenses", groups: [], expenses: [], activities: [], friends: [] });
        const name = fbUser.displayName || (fbUser.email || "User").split("@")[0];
        this.currentUser = {
          id: fbUser.uid,
          uid: fbUser.uid,     // the real Firebase user ID
          name,
          email: fbUser.email || "",
          photoURL: fbUser.photoURL || "",
          avatar: this.getInitials(name),
          provider: "google.com"
        };
        if (this.stopWatching) this.stopWatching();
        saveUserProfile(fbUser).catch(err => console.error("Could not sync user profile", err));
        this.stopWatching = watchUserData(fbUser.uid, data => {
          Object.assign(window.SplitwiseStore.state, data);
          if (this.onUserChange) this.onUserChange(this.currentUser);
        }, err => console.error("Could not load Splitwise data", err));
        if (inviteToken && this.inviteAttempted !== inviteToken) {
          this.inviteAttempted = inviteToken;
          window.DB.joinGroupWithInvite(inviteToken, fbUser.uid).then(groupId => {
            window.SplitwiseStore.state.activeNav = `group:${groupId}`;
            window.history.replaceState({}, "", `${window.location.pathname}${window.location.hash}`);
            if (this.onUserChange) this.onUserChange(this.currentUser);
          }).catch(error => {
            if (window.showToast) window.showToast(error.message || "Could not join the group", "error");
            window.history.replaceState({}, "", `${window.location.pathname}${window.location.hash}`);
          });
        }
      } else {
        if (this.stopWatching) this.stopWatching();
        this.stopWatching = null;
        Object.assign(window.SplitwiseStore.state, { activeNav: "groups", groupDetailTab: "expenses", groups: [], expenses: [], activities: [], friends: [] });
        this.currentUser = null;
      }
      if (this.onUserChange) this.onUserChange(this.currentUser);
    });
  },

  async signInWithGoogle() {
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      console.error("Google sign-in failed", err);
      if (window.showToast) window.showToast("Sign-in failed: " + (err.code || err.message), "error");
    }
  },

  async updateDisplayName(name) {
    const cleanName = String(name || "").trim();
    if (!auth.currentUser || !cleanName) throw new Error("Enter a name first");
    await updateProfile(auth.currentUser, { displayName: cleanName });
    await saveUserProfile(auth.currentUser);
    this.currentUser.name = cleanName;
    this.currentUser.avatar = this.getInitials(cleanName);
    return this.currentUser;
  },

  signOut() {
    return signOut(auth);
  },

  getInitials(name) {
    return name.split(" ").filter(Boolean).map(n => n[0]).join("").toUpperCase().slice(0, 2) || "G";
  }
};
