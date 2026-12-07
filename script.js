// Firebase-backed Aalign company workspace.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, deleteUser, signOut,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, onSnapshot, addDoc, updateDoc,
  deleteDoc, setDoc, serverTimestamp, query, where
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-functions.js";
import { firebaseConfig } from "./firebase-config.js";

const configReady = ["apiKey", "authDomain", "projectId", "appId"].every(key =>
  typeof firebaseConfig[key] === "string" && firebaseConfig[key].length > 0 && !firebaseConfig[key].startsWith("REPLACE_")
);
const authScreen = document.getElementById("auth-screen");
const shell = document.getElementById("app-shell");
const authMessage = document.getElementById("auth-message");
const content = document.getElementById("content");
const recordDialog = document.getElementById("record-dialog");
const accountDialog = document.getElementById("account-dialog");
const state = { user: null, profile: null, users: [], attendance: [], leads: [], revenue: [], salaries: [], marketing: [], settings: {}, page: "dashboard", preview: null, unsubscribers: [], editingId: null, toastTimer: null, signupSetup: null };
const icons = { dashboard: "▦", employees: "♙", attendance: "◷", sales: "↗", revenue: "◈", salaries: "▣", marketing: "▤", performance: "⌁", profile: "◉", settings: "⚙" };
const pageInfo = {
  dashboard: ["Overview", "dashboard"],
  employees: ["People & access", "employees"],
  attendance: ["Attendance", "attendance"],
  sales: ["Sales pipeline", "sales"],
  revenue: ["Revenue", "revenue"],
  salaries: ["Salaries", "salaries"],
  marketing: ["Content calendar", "marketing"],
  performance: ["Performance", "performance"],
  profile: ["My profile", "profile"],
  settings: ["Company settings", "settings"]
};
const permissionPages = ["attendance", "sales", "marketing", "performance", "profile"];
const statuses = ["New Lead", "Connection Sent", "Follow-up", "Replied", "Positive Response", "Not Interested", "Appointment Scheduled", "Appointment Completed", "No-show"];

function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function isFounder() { return state.profile?.role === "founder"; }
function viewedUid() { return state.preview?.uid || state.user?.uid; }
function previewing() { return Boolean(state.preview); }
function canAccess(page) {
  if (previewing()) return page === "dashboard" || ["attendance", "sales", "marketing", "performance"].some(permission => permission === page && state.preview.permissions?.includes(permission));
  if (isFounder()) return true;
  if (page === "dashboard") return true;
  return Boolean(state.profile?.permissions?.includes(page));
}
function notify(message, error = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("visible"), 3600);
}
function showAppError(message) {
  const node = document.getElementById("app-message");
  node.textContent = message;
  node.classList.remove("hidden");
}
function ensureLiveConfig() {
  if (!configReady) {
    authMessage.innerHTML = 'Firebase is not configured yet. Add your project web configuration in <code>firebase-config.js</code>, then reload.';
    authMessage.classList.add("error");
    return false;
  }
  return true;
}

document.getElementById("today").textContent = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
document.getElementById("login-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!ensureLiveConfig()) return;
  const form = new FormData(event.currentTarget);
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  authMessage.textContent = "";
  try {
    await signInWithEmailAndPassword(auth, String(form.get("email")).trim(), String(form.get("password")));
  } catch (error) {
    authMessage.textContent = error.code === "auth/too-many-requests"
      ? "Too many sign-in attempts. Please wait and try again."
      : "Sign-in failed. Check your email and password, then try again.";
    authMessage.classList.add("error");
  } finally { button.disabled = false; }
});

function showAuthPanel(panel) {
  document.getElementById("signin-panel").classList.toggle("hidden", panel !== "signin");
  document.getElementById("signup-panel").classList.toggle("hidden", panel !== "signup");
  authMessage.textContent = "";
  authMessage.classList.remove("error");
}
document.getElementById("show-signup").addEventListener("click", () => showAuthPanel("signup"));
document.getElementById("show-signin").addEventListener("click", () => showAuthPanel("signin"));
document.getElementById("signup-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!ensureLiveConfig()) return;
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const displayName = String(form.get("displayName")).trim();
  const email = String(form.get("email")).trim().toLowerCase();
  const password = String(form.get("password"));
  const confirmPassword = String(form.get("confirmPassword"));
  const button = formElement.querySelector("button[type=submit]");
  if (password !== confirmPassword) {
    authMessage.textContent = "The passwords do not match.";
    authMessage.classList.add("error");
    return;
  }
  button.disabled = true;
  authMessage.textContent = "";
  authMessage.classList.remove("error");
  let signupStage = "authentication";
  const signupSetup = (async () => {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    signupStage = "profile setup";
    try {
      await setDoc(doc(db, "users", credential.user.uid), {
        uid: credential.user.uid,
        displayName,
        email,
        role: "employee",
        department: "General",
        phone: "",
        active: true,
        permissions: ["profile"],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      try {
        await deleteUser(credential.user);
      } catch (cleanupError) {
        console.error("Could not remove account after profile setup failed", cleanupError);
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.error("Could not sign out after profile setup failed", signOutError);
        }
      }
      throw error;
    }
    return credential;
  })();
  state.signupSetup = signupSetup;
  try {
    await signupSetup;
  } catch (error) {
    console.error("Team account signup failed", error);
    const messages = {
      "auth/email-already-in-use": "An account already uses this email. Sign in or use a different email.",
      "auth/weak-password": "Choose a stronger password with at least 6 characters.",
      "auth/configuration-not-found": "Firebase Authentication is not set up for this project. In Firebase Console, open Authentication → Get started, enable Email/Password under Sign-in method, and save.",
      "auth/operation-not-allowed": "Email/password signup is disabled. Enable Email/Password in Firebase Authentication settings.",
      "auth/unauthorized-domain": "This website domain is not authorized. Add it under Firebase Authentication → Settings → Authorized domains.",
      "auth/network-request-failed": "Firebase could not be reached. Check your internet connection and try again.",
      "auth/invalid-email": "Enter a valid email address.",
      "permission-denied": `Firestore blocked profile setup. Deploy the rules to Firebase project ${firebaseConfig.projectId} with "firebase deploy --only firestore:rules --project ${firebaseConfig.projectId}", then try again.`
    };
    const code = error?.code || "unknown";
    authMessage.textContent = messages[code]
      || `Could not complete ${signupStage} (${code}). Check the browser console for details.`;
    authMessage.classList.add("error");
  } finally {
    if (state.signupSetup === signupSetup) state.signupSetup = null;
    button.disabled = false;
  }
});

document.getElementById("sign-out").addEventListener("click", () => signOut(auth));
document.getElementById("menu-toggle").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
document.getElementById("user-menu").addEventListener("click", () => navigate("profile"));
document.querySelectorAll("[data-close-dialog]").forEach(button => button.addEventListener("click", () => button.closest("dialog").close()));
document.getElementById("record-form").addEventListener("submit", saveRecord);
document.getElementById("account-form").addEventListener("submit", saveAccount);

let app, auth, db, functions;
if (configReady) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  functions = getFunctions(app);
  onAuthStateChanged(auth, async user => {
    clearSubscriptions();
    if (!user) {
      state.user = null; state.profile = null; state.preview = null;
      shell.classList.add("hidden"); authScreen.classList.remove("hidden");
      return;
    }
    if (state.signupSetup) {
      try { await state.signupSetup; }
      catch (error) {
        console.error("Could not finish the new account profile setup", error);
        return;
      }
    }
    state.user = user;
    try {
      const profileSnap = await getDoc(doc(db, "users", user.uid));
      if (!profileSnap.exists() || profileSnap.data().active !== true) {
        await signOut(auth);
        authMessage.textContent = "This account is not active. Contact a founder for access.";
        authMessage.classList.add("error");
        return;
      }
      state.profile = { uid: user.uid, ...profileSnap.data() };
      state.preview = null;
      authScreen.classList.add("hidden"); shell.classList.remove("hidden");
      document.getElementById("user-name").textContent = state.profile.displayName || user.email;
      document.getElementById("user-role").textContent = roleLabel(state.profile);
      document.getElementById("user-avatar").textContent = (state.profile.displayName || user.email || "A").trim().charAt(0).toUpperCase();
      startSubscriptions();
      drawNavigation();
      navigate("dashboard");
    } catch (error) {
      showAppError("Could not load your account. Check your Firestore rules and connection, then reload.");
      console.error("Could not load signed-in profile", error);
    }
  });
}

function roleLabel(profile) {
  if (profile.role === "founder") return "Founder";
  return profile.role === "intern" ? "Intern" : "Employee";
}
function clearSubscriptions() {
  state.unsubscribers.forEach(unsubscribe => unsubscribe());
  state.unsubscribers = [];
}
function subscribeTo(name, constraints, key) {
  const ref = collection(db, name);
  const target = constraints?.length ? query(ref, ...constraints) : ref;
  state.unsubscribers.push(onSnapshot(target, snapshot => {
    state[key] = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    if (state.page) renderPage();
  }, error => {
    console.error(`Could not load ${name}`, error);
    showAppError(`Could not load ${name}. Verify Firestore rules and your network connection.`);
  }));
}
function startSubscriptions() {
  clearSubscriptions();
  state.users = []; state.attendance = []; state.leads = []; state.revenue = []; state.salaries = []; state.marketing = [];
  state.unsubscribers.push(onSnapshot(doc(db, "users", state.user.uid), snapshot => {
    if (!snapshot.exists() || snapshot.data().active !== true) {
      signOut(auth).catch(error => console.error("Could not sign out inactive account", error));
      return;
    }
    const updated = { uid: state.user.uid, ...snapshot.data() };
    const accessChanged = updated.role !== state.profile.role
      || JSON.stringify(updated.permissions || []) !== JSON.stringify(state.profile.permissions || []);
    state.profile = updated;
    document.getElementById("user-name").textContent = updated.displayName || state.user.email;
    document.getElementById("user-role").textContent = roleLabel(updated);
    document.getElementById("user-avatar").textContent = (updated.displayName || state.user.email || "A").trim().charAt(0).toUpperCase();
    if (accessChanged) {
      startSubscriptions();
      if (!canAccess(state.page)) state.page = "dashboard";
      drawNavigation();
    }
    renderPage();
  }, error => {
    console.error("Could not refresh account access", error);
    showAppError("Could not refresh your account access. Check your connection.");
  }));
  if (isFounder()) subscribeTo("users", [], "users");
  else state.users = [state.profile];
  if (isFounder()) subscribeTo("attendance", [], "attendance");
  else if (state.profile.permissions?.includes("attendance") || state.profile.permissions?.includes("performance")) {
    subscribeTo("attendance", [where("employeeId", "==", state.user.uid)], "attendance");
  }
  if (isFounder()) subscribeTo("leads", [], "leads");
  else if (state.profile.permissions?.includes("sales") || state.profile.permissions?.includes("performance")) {
    subscribeTo("leads", [where("assignedTo", "==", state.user.uid)], "leads");
  }
  if (isFounder()) {
    subscribeTo("revenue", [], "revenue");
    subscribeTo("salaries", [], "salaries");
  }
  if (isFounder()) subscribeTo("marketing", [], "marketing");
  else if (state.profile.permissions?.includes("marketing")) subscribeTo("marketing", [where("assignedTo", "==", state.user.uid)], "marketing");
  state.unsubscribers.push(onSnapshot(doc(db, "settings", "company"), snapshot => {
    state.settings = snapshot.exists() ? snapshot.data() : {};
    if (state.page === "settings") renderPage();
  }, error => console.error("Could not load company settings", error)));
}

function drawNavigation() {
  const pages = previewing()
    ? ["dashboard", ...["attendance", "sales", "marketing", "performance"].filter(canAccess)]
    : isFounder()
    ? ["dashboard", "employees", "attendance", "sales", "revenue", "salaries", "marketing", "performance", "profile", "settings"]
    : ["dashboard", ...permissionPages.filter(canAccess)];
  document.getElementById("navigation").innerHTML = pages.map(page =>
    `<button class="nav ${state.page === page ? "active" : ""}" data-page="${page}"><span class="nav-icon">${icons[page]}</span><span>${pageInfo[page][0]}</span></button>`
  ).join("");
  document.querySelectorAll(".nav").forEach(button => button.addEventListener("click", () => navigate(button.dataset.page)));
}
function navigate(page) {
  if (!pageInfo[page] || !canAccess(page)) return;
  state.page = page;
  if (previewing() && ["profile", "settings"].includes(page)) state.page = "dashboard";
  document.getElementById("page-title").textContent = pageInfo[state.page][0];
  document.getElementById("sidebar").classList.remove("open");
  drawNavigation();
  renderPage();
}
function renderPage() {
  if (!state.profile) return;
  const title = pageInfo[state.page]?.[0] || "Overview";
  document.getElementById("page-title").textContent = title;
  renderPreviewBanner();
  const renderers = {
    dashboard: renderDashboard, employees: renderEmployees, attendance: renderAttendance,
    sales: renderSales, revenue: renderRevenue, salaries: renderSalaries, marketing: renderMarketing, performance: renderPerformance,
    profile: renderProfile, settings: renderSettings
  };
  (renderers[state.page] || renderDashboard)();
  drawNavigation();
}
function renderPreviewBanner() {
  const banner = document.getElementById("preview-banner");
  if (!previewing()) { banner.classList.add("hidden"); banner.innerHTML = ""; return; }
  banner.classList.remove("hidden");
  banner.innerHTML = `<span>Read-only portal preview: <b>${escapeHtml(state.preview.displayName || "Team member")}</b></span><button class="btn secondary" id="exit-preview">Exit preview</button>`;
  banner.querySelector("#exit-preview").onclick = () => { state.preview = null; navigate("employees"); };
}
function currentProfile() {
  return state.preview || state.profile;
}
function getAttendance() { return state.attendance.filter(row => !previewing() || row.employeeId === viewedUid()); }
function getLeads() { return state.leads.filter(row => !previewing() || row.assignedTo === viewedUid()); }
function getMarketing() { return state.marketing.filter(row => !previewing() || row.assignedTo === viewedUid()); }
function metricCard(label, value, note, icon) {
  return `<article class="metric-card"><div class="metric-top"><span>${escapeHtml(label)}</span><i>${icon}</i></div><strong>${value}</strong><small>${escapeHtml(note)}</small></article>`;
}
function renderDashboard() {
  const founder = isFounder() && !previewing();
  const profile = currentProfile();
  const attendance = getAttendance(), leads = getLeads(), tasks = getMarketing();
  const today = localDate();
  const present = attendance.filter(item => item.date === today && item.checkIn).length;
  const booked = leads.filter(item => item.status === "Appointment Scheduled").length;
  const metrics = founder
    ? [["Team members", state.users.filter(item => item.active).length, "Active employees and interns", "♙"], ["Present today", present, "Check-ins recorded today", "◷"], ["Open leads", leads.filter(item => !["Not Interested", "Appointment Completed", "No-show"].includes(item.status)).length, "Across the sales pipeline", "↗"], ["Appointments", booked, "Upcoming meetings booked", "▣"]]
    : [["My attendance", attendance.filter(item => item.employeeId === viewedUid()).length, "Days recorded", "◷"], ["Assigned leads", leads.length, "In your pipeline", "↗"], ["Positive responses", leads.reduce((sum, item) => sum + Number(item.positiveResponses || 0), 0), "Recorded to date", "✦"], ["Content tasks", tasks.length, "Assigned to you", "▤"]];
  const greetingName = (profile.displayName || "there").split(" ")[0];
  const quickActions = previewing()
    ? `<button class="btn primary" disabled>Read-only preview</button><button class="btn secondary" data-action="sales">View my leads</button>`
    : founder
    ? `<button class="btn primary" data-action="employees">＋ Add team member</button><button class="btn secondary" data-action="sales">＋ Add lead</button><button class="btn secondary" data-action="marketing">＋ Schedule content</button>`
    : [
      canAccess("attendance") ? `<button class="btn primary" data-action="attendance">${attendance.some(item => item.date === today && item.employeeId === viewedUid() && item.checkIn && !item.checkOut) ? "Check out" : "Check in"} today</button>` : "",
      canAccess("sales") ? `<button class="btn secondary" data-action="sales">View my leads</button>` : ""
    ].filter(Boolean).join("") || `<p class="form-hint">No work permissions are assigned yet. Contact a founder to enable your CRM features.</p>`;
  const deadlines = tasks.slice().sort((a, b) => String(a.scheduledAt || "").localeCompare(String(b.scheduledAt || ""))).slice(0, 4);
  content.innerHTML = `
    <section class="welcome-card"><div><p class="eyebrow">${founder ? "COMPANY OVERVIEW" : `${escapeHtml(roleLabel(profile).toUpperCase())} PORTAL`}</p><h2>${founder ? "Good to see you," : "Welcome back,"} <span>${escapeHtml(greetingName)}.</span></h2><p>${founder ? "Your company, people and pipeline at a glance." : "Your workday, priorities and progress in one place."}</p></div><div class="welcome-mark">A</div></section>
    <div class="metric-grid">${metrics.map(item => metricCard(...item)).join("")}</div>
    <div class="dashboard-grid"><section class="panel"><div class="panel-heading"><div><p class="eyebrow">YOUR WORKSPACE</p><h3>Quick actions</h3></div></div><div class="action-row">${quickActions}</div></section>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">UP NEXT</p><h3>${founder ? "Company pulse" : "Upcoming content"}</h3></div></div>${founder ? renderPulse() : renderUpcoming(deadlines)}</section></div>
    ${founder ? renderPipelineSummary() : renderPersonalProgress(leads)}
  `;
  content.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => {
    if (!canAccess(button.dataset.action)) return;
    navigate(button.dataset.action);
    if (button.dataset.action === "attendance" && !founder && !previewing()) toggleCheckIn();
  }));
  content.querySelectorAll("[data-page-link]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.pageLink)));
}
function renderPulse() {
  const total = state.leads.length;
  const interested = state.leads.filter(item => item.status === "Positive Response").length;
  const completed = state.leads.filter(item => item.status === "Appointment Completed").length;
  const rate = total ? Math.round((interested / total) * 100) : 0;
  return `<div class="pulse-stats"><div><span class="pulse-number">${total}</span><span>Tracked leads</span></div><div><span class="pulse-number">${interested}</span><span>Positive responses</span></div><div><span class="pulse-number">${completed}</span><span>Meetings completed</span></div></div><div class="progress-label"><span>Positive response rate</span><b>${rate}%</b></div><div class="progress-track"><span style="width:${rate}%"></span></div>`;
}
function renderPipelineSummary() {
  if (!isFounder() || previewing()) return "";
  const counts = statuses.slice(0, 6).map(status => [status, state.leads.filter(lead => lead.status === status).length]);
  const max = Math.max(1, ...counts.map(item => item[1]));
  return `<section class="panel pipeline-panel"><div class="panel-heading"><div><p class="eyebrow">SALES OVERVIEW</p><h3>Lead pipeline</h3></div><button class="text-btn" data-page-link="sales">View all →</button></div><div class="bar-chart">${counts.map(([status, value]) => `<div class="bar-group"><div class="bar-value">${value}</div><div class="bar-track"><i style="height:${Math.max(3, value / max * 100)}%"></i></div><div class="bar-label">${escapeHtml(status)}</div></div>`).join("")}</div></section>`;
}
function renderPersonalProgress(leads) {
  const total = leads.reduce((sum, item) => sum + Number(item.connectionRequests || 0), 0);
  const followUps = leads.reduce((sum, item) => sum + Number(item.followUps || 0), 0);
  const replies = leads.reduce((sum, item) => sum + Number(item.replies || 0), 0);
  return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">PERSONAL PERFORMANCE</p><h3>Outreach activity</h3></div><button class="text-btn" data-page-link="performance">View report →</button></div><div class="activity-stats"><div><b>${total}</b><span>Connection requests</span></div><div><b>${followUps}</b><span>Follow-ups</span></div><div><b>${replies}</b><span>Replies</span></div></div></section>`;
}
function renderUpcoming(items) {
  if (!items.length) return `<div class="empty compact"><span class="empty-icon">✦</span><p>No upcoming tasks yet.</p></div>`;
  return `<div class="upcoming-list">${items.map(item => `<div class="upcoming-item"><span class="date-block">${formatDay(item.scheduledAt)}</span><div><b>${escapeHtml(item.title || "Content task")}</b><small>${escapeHtml(item.platform || "Content")} · ${escapeHtml(item.status || "Idea")}</small></div></div>`).join("")}</div>`;
}
function formatDay(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : `<b>${date.toLocaleDateString(undefined, { day: "2-digit" })}</b><small>${date.toLocaleDateString(undefined, { month: "short" })}</small>`;
}
function renderEmployees() {
  const rows = state.users.filter(user => user.role !== "founder");
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">PEOPLE & ACCESS</p><h2>Manage your team</h2><p>Provision company accounts, assign access and preview personal portals.</p></div><button class="btn primary" id="add-member">＋ Add team member</button></div>
    <div class="metric-grid mini-metrics">${metricCard("Team members", rows.length, "All employee and intern accounts", "♙")}${metricCard("Active accounts", rows.filter(user => user.active).length, "Can sign in to workspace", "✓")}${metricCard("Departments", new Set(rows.map(user => user.department).filter(Boolean)).size, "Represented across the team", "⌂")}</div>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">DIRECTORY</p><h3>Employees & interns</h3></div><label class="search-wrap"><span>⌕</span><input id="team-search" placeholder="Search people"></label></div><div class="table-wrap"><table><thead><tr><th>TEAM MEMBER</th><th>DEPARTMENT</th><th>ROLE</th><th>ACCESS</th><th>STATUS</th><th></th></tr></thead><tbody>${rows.length ? rows.map(user => `<tr><td><div class="person-cell"><span class="avatar soft">${escapeHtml((user.displayName || "?").charAt(0).toUpperCase())}</span><span><b>${escapeHtml(user.displayName || "Unnamed")}</b><small>${escapeHtml(user.email || "")}</small></span></div></td><td>${escapeHtml(user.department || "—")}</td><td>${escapeHtml(roleLabel(user))}</td><td><span class="permission-summary">${escapeHtml((user.permissions || []).map(x => x[0].toUpperCase() + x.slice(1)).join(", ") || "Profile only")}</span></td><td><span class="status ${user.active ? "good" : "muted"}">${user.active ? "Active" : "Inactive"}</span></td><td><div class="row-actions"><button class="text-btn" data-preview="${user.uid}">Preview</button><button class="text-btn" data-edit-user="${user.uid}">Manage</button></div></td></tr>`).join("") : `<tr><td colspan="6"><div class="empty"><span class="empty-icon">♙</span><h3>Your team directory is ready</h3><p>Create employee or intern accounts to get started. Founder accounts are configured securely in Firebase.</p><button class="btn primary" id="empty-add-member">＋ Add first team member</button></div></td></tr>`}</tbody></table></div></section>`;
  document.getElementById("add-member").onclick = () => openAccountDialog();
  document.getElementById("empty-add-member")?.addEventListener("click", () => openAccountDialog());
  document.getElementById("team-search").addEventListener("input", event => {
    const term = event.target.value.toLowerCase();
    content.querySelectorAll("tbody tr").forEach(row => row.classList.toggle("hidden", !row.textContent.toLowerCase().includes(term)));
  });
  content.querySelectorAll("[data-preview]").forEach(button => button.onclick = () => {
    state.preview = rows.find(user => user.uid === button.dataset.preview);
    state.page = "dashboard"; renderPage();
  });
  content.querySelectorAll("[data-edit-user]").forEach(button => button.onclick = () => openAccountDialog(rows.find(user => user.uid === button.dataset.editUser)));
}

function renderAttendance() {
  const rows = getAttendance().slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const ownToday = rows.find(item => item.employeeId === viewedUid() && item.date === localDate());
  const memberCanEdit = !isFounder() && !previewing();
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">${isFounder() && !previewing() ? "PEOPLE OPERATIONS" : "MY WORKDAY"}</p><h2>${isFounder() && !previewing() ? "Attendance records" : "Attendance & time"}</h2><p>${isFounder() && !previewing() ? "Review daily check-ins and attendance history." : "Record your workday and review your personal history."}</p></div>${memberCanEdit ? `<button class="btn primary" id="check-action">${ownToday?.checkIn && !ownToday.checkOut ? "Check out" : "Check in"}</button>` : ""}</div>
    <div class="metric-grid mini-metrics">${metricCard("Days recorded", rows.length, "Attendance history", "◷")}${metricCard("Present", rows.filter(item => item.status === "Present" || item.checkIn).length, "Check-ins recorded", "✓")}${metricCard("On leave", rows.filter(item => item.status === "Leave").length, "Leave entries", "⌂")}</div>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">ATTENDANCE LOG</p><h3>${isFounder() && !previewing() ? "All team members" : "My history"}</h3></div>${isFounder() && !previewing() ? `<button class="btn secondary" id="add-attendance">＋ Add record</button>` : ""}</div><div class="table-wrap"><table><thead><tr>${isFounder() && !previewing() ? "<th>TEAM MEMBER</th>" : ""}<th>DATE</th><th>STATUS</th><th>CHECK-IN</th><th>CHECK-OUT</th><th>HOURS</th><th>NOTES</th>${isFounder() && !previewing() ? "<th></th>" : ""}</tr></thead><tbody>${rows.length ? rows.map(row => `<tr>${isFounder() && !previewing() ? `<td>${escapeHtml(row.employeeName || "—")}</td>` : ""}<td>${formatDate(row.date)}</td><td><span class="status ${row.checkIn || row.status === "Present" ? "good" : "muted"}">${escapeHtml(row.status || (row.checkIn ? "Present" : "—"))}</span></td><td>${escapeHtml(row.checkIn || "—")}</td><td>${escapeHtml(row.checkOut || "—")}</td><td>${duration(row.checkIn, row.checkOut)}</td><td>${escapeHtml(row.notes || "—")}</td>${isFounder() && !previewing() ? `<td><div class="row-actions"><button class="text-btn" data-edit-attendance="${row.id}">Manage</button><button class="text-btn danger" data-delete-attendance="${row.id}">Delete</button></div></td>` : ""}</tr>`).join("") : `<tr><td colspan="8"><div class="empty"><span class="empty-icon">◷</span><p>No attendance records yet.</p></div></td></tr>`}</tbody></table></div></section>`;
  document.getElementById("check-action")?.addEventListener("click", toggleCheckIn);
  document.getElementById("add-attendance")?.addEventListener("click", () => openRecordDialog("attendance"));
  content.querySelectorAll("[data-edit-attendance]").forEach(button => button.onclick = () => openRecordDialog("attendance", rows.find(row => row.id === button.dataset.editAttendance)));
  content.querySelectorAll("[data-delete-attendance]").forEach(button => button.onclick = () => deleteRecord("attendance", button.dataset.deleteAttendance));
}
function duration(start, end) {
  if (!start || !end) return "—";
  const [sh, sm] = start.split(":").map(Number), [eh, em] = end.split(":").map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  return mins > 0 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : "—";
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
function clockTime() {
  return new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
}
async function toggleCheckIn() {
  if (previewing()) return;
  const today = localDate();
  const record = state.attendance.find(item => item.employeeId === state.user.uid && item.date === today);
  try {
    if (!record) {
      await addDoc(collection(db, "attendance"), { employeeId: state.user.uid, employeeName: state.profile.displayName || state.user.email, date: today, status: "Present", checkIn: clockTime(), checkOut: "", notes: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      notify("Checked in. Have a focused day!");
    } else if (record.checkIn && !record.checkOut) {
      await updateDoc(doc(db, "attendance", record.id), { checkOut: clockTime(), updatedAt: serverTimestamp() });
      notify("Checked out. Your attendance is updated.");
    } else notify("You already recorded today's check-in and check-out.", true);
  } catch (error) { reportError(error, "Could not update attendance."); }
}

function renderSales() {
  const rows = getLeads().slice().sort((a, b) => String(a.followUpDate || "").localeCompare(String(b.followUpDate || "")));
  const founder = isFounder() && !previewing();
  const totalConnections = rows.reduce((sum, item) => sum + Number(item.connectionRequests || 0), 0);
  const totalReplies = rows.reduce((sum, item) => sum + Number(item.replies || 0), 0);
  const positive = rows.reduce((sum, item) => sum + Number(item.positiveResponses || 0), 0);
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">RELATIONSHIP MANAGEMENT</p><h2>${founder ? "Sales pipeline" : "My assigned leads"}</h2><p>${founder ? "Track outreach, appointments and outcomes across the team." : "Manage your assigned prospects and log each outreach outcome."}</p></div>${founder ? `<button class="btn primary" id="add-lead">＋ Add lead</button>` : ""}</div>
    <div class="metric-grid mini-metrics">${metricCard("Connection requests", totalConnections, "Logged across leads", "↗")}${metricCard("Replies", totalReplies, "Prospect responses", "↩")}${metricCard("Positive responses", positive, "Interested prospects", "✦")}${metricCard("Meetings booked", rows.filter(item => item.status === "Appointment Scheduled").length, "Scheduled appointments", "▣")}</div>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">PROSPECTS</p><h3>Lead records</h3></div><label class="search-wrap"><span>⌕</span><input id="lead-search" placeholder="Search leads"></label></div><div class="table-wrap"><table><thead><tr><th>LEAD / COMPANY</th>${founder ? "<th>ASSIGNED TO</th>" : ""}<th>STATUS</th><th>CONNECTIONS</th><th>FOLLOW-UP</th><th>APPOINTMENT</th><th></th></tr></thead><tbody>${rows.length ? rows.map(lead => `<tr><td><div class="lead-name"><b>${escapeHtml(lead.name || "Unnamed lead")}</b><small>${escapeHtml(lead.company || "—")}${lead.linkedin ? ` · <a href="${safeUrl(lead.linkedin)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>` : ""}</small></div></td>${founder ? `<td>${escapeHtml(displayName(lead.assignedTo))}</td>` : ""}<td><span class="status ${statusClass(lead.status)}">${escapeHtml(lead.status || "New Lead")}</span></td><td>${Number(lead.connectionRequests || 0)}</td><td>${formatDate(lead.followUpDate)}</td><td>${formatDateTime(lead.appointmentDate)}</td><td><div class="row-actions"><button class="text-btn" data-edit-lead="${lead.id}">${founder ? "Manage" : previewing() ? "View" : "Update"}</button>${founder ? `<button class="text-btn danger" data-delete-lead="${lead.id}">Delete</button>` : ""}</div></td></tr>`).join("") : `<tr><td colspan="7"><div class="empty"><span class="empty-icon">↗</span><p>No leads assigned or added yet.</p></div></td></tr>`}</tbody></table></div></section>`;
  document.getElementById("add-lead")?.addEventListener("click", () => openRecordDialog("sales"));
  content.querySelectorAll("[data-edit-lead]").forEach(button => button.onclick = () => openRecordDialog("sales", rows.find(row => row.id === button.dataset.editLead)));
  content.querySelectorAll("[data-delete-lead]").forEach(button => button.onclick = () => deleteRecord("leads", button.dataset.deleteLead));
  document.getElementById("lead-search")?.addEventListener("input", filterTable);
}
function statusClass(status = "") {
  if (["Positive Response", "Appointment Completed", "Replied"].includes(status)) return "good";
  if (["Not Interested", "No-show"].includes(status)) return "muted";
  if (["Follow-up", "Appointment Scheduled"].includes(status)) return "gold";
  return "";
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? escapeHtml(url.href) : "#";
  } catch { return "#"; }
}
function displayName(uid) { return state.users.find(user => user.uid === uid)?.displayName || "Unassigned"; }
function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : escapeHtml(date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }));
}

function renderMarketing() {
  const rows = getMarketing().slice().sort((a, b) => String(a.scheduledAt || "").localeCompare(String(b.scheduledAt || "")));
  const founder = isFounder() && !previewing();
  const month = new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" });
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">AAALIGN CONTENT STUDIO</p><h2>Marketing calendar</h2><p>Plan and track content across the company's social channels.</p></div>${founder ? `<button class="btn primary" id="add-content">＋ Schedule content</button>` : ""}</div>
    <section class="panel calendar-panel"><div class="panel-heading"><div><p class="eyebrow">CONTENT PLAN</p><h3>${month}</h3></div><div class="platform-legend"><span>● Instagram</span><span>● LinkedIn</span><span>● CMO / CTO</span></div></div>${renderCalendar(rows)}</section>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">EDITORIAL QUEUE</p><h3>${founder ? "All content" : "Assigned to me"}</h3></div><label class="search-wrap"><span>⌕</span><input id="content-search" placeholder="Search content"></label></div><div class="table-wrap"><table><thead><tr><th>CONTENT</th><th>CHANNEL</th>${founder ? "<th>ASSIGNED TO</th>" : ""}<th>SCHEDULED</th><th>STATUS</th><th>PUBLISHED URL</th><th></th></tr></thead><tbody>${rows.length ? rows.map(item => `<tr><td><b>${escapeHtml(item.title || "Untitled content")}</b></td><td>${escapeHtml(item.platform || "—")}</td>${founder ? `<td>${escapeHtml(displayName(item.assignedTo))}</td>` : ""}<td>${formatDateTime(item.scheduledAt)}</td><td><span class="status ${item.status === "Published" ? "good" : ""}">${escapeHtml(item.status || "Idea")}</span></td><td>${item.publishedUrl ? `<a href="${safeUrl(item.publishedUrl)}" target="_blank" rel="noopener noreferrer">Open ↗</a>` : "—"}</td><td><div class="row-actions"><button class="text-btn" data-edit-content="${item.id}">${founder ? "Manage" : previewing() ? "View" : "Update"}</button>${founder ? `<button class="text-btn danger" data-delete-content="${item.id}">Delete</button>` : ""}</div></td></tr>`).join("") : `<tr><td colspan="7"><div class="empty"><span class="empty-icon">▤</span><p>No marketing tasks yet.</p></div></td></tr>`}</tbody></table></div></section>`;
  document.getElementById("add-content")?.addEventListener("click", () => openRecordDialog("marketing"));
  content.querySelectorAll("[data-edit-content]").forEach(button => button.onclick = () => openRecordDialog("marketing", rows.find(row => row.id === button.dataset.editContent)));
  content.querySelectorAll("[data-delete-content]").forEach(button => button.onclick = () => deleteRecord("marketing", button.dataset.deleteContent));
  content.querySelectorAll("[data-calendar-edit]").forEach(button => button.onclick = () => openRecordDialog("marketing", rows.find(row => row.id === button.dataset.calendarEdit)));
  document.getElementById("content-search")?.addEventListener("input", filterTable);
}
function renderCalendar(rows) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start); date.setDate(start.getDate() + index);
    const key = localDate(date);
    const events = rows.filter(item => String(item.scheduledAt || "").slice(0, 10) === key);
    return `<div class="calendar-day ${date.getMonth() !== now.getMonth() ? "outside" : ""} ${key === localDate() ? "today" : ""}"><span>${date.getDate()}</span>${events.slice(0, 2).map(item => `<button class="calendar-event" data-calendar-edit="${item.id}" title="${escapeHtml(item.title || "")}">${escapeHtml(item.title || "Content")}</button>`).join("")}${events.length > 2 ? `<small>+${events.length - 2} more</small>` : ""}</div>`;
  }).join("");
  return `<div class="calendar-grid calendar-weekdays">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => `<div>${day}</div>`).join("")}</div><div class="calendar-grid">${days}</div>`;
}

function formatMoney(amount, currency) {
  const value = Number(amount || 0);
  const code = currency || "PKR";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${escapeHtml(code)} ${value.toFixed(2)}`;
  }
}
function formatCurrencyTotals(rows) {
  const totals = new Map();
  rows.forEach(row => {
    const currency = row.currency || "PKR";
    totals.set(currency, (totals.get(currency) || 0) + Number(row.amount || 0));
  });
  return [...totals].map(([currency, amount]) => formatMoney(amount, currency)).join(" · ") || "—";
}
function renderRevenue() {
  if (!isFounder() || previewing()) return;
  const rows = state.revenue.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const month = localDate().slice(0, 7);
  const thisMonth = rows.filter(row => String(row.date || "").startsWith(month));
  const received = thisMonth.filter(row => row.status === "Received");
  const pending = thisMonth.filter(row => row.status === "Pending");
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">FINANCE</p><h2>Revenue</h2><p>Track company income. This page is visible to founders only.</p></div><button class="btn primary" id="add-revenue">＋ Add revenue</button></div>
    <div class="metric-grid mini-metrics">${metricCard("Received this month", formatCurrencyTotals(received), "Confirmed revenue", "◈")}${metricCard("Pending this month", formatCurrencyTotals(pending), "Awaiting receipt", "◷")}${metricCard("Revenue records", rows.length, "All recorded entries", "▤")}</div>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">INCOME RECORDS</p><h3>Revenue entries</h3></div><label class="search-wrap"><span>⌕</span><input id="revenue-search" placeholder="Search revenue"></label></div><div class="table-wrap"><table><thead><tr><th>DATE</th><th>SOURCE / CLIENT</th><th>CATEGORY</th><th>AMOUNT</th><th>STATUS</th><th>NOTES</th><th></th></tr></thead><tbody>${rows.length ? rows.map(row => `<tr><td>${formatDate(row.date)}</td><td><b>${escapeHtml(row.source || "—")}</b></td><td>${escapeHtml(row.category || "—")}</td><td>${formatMoney(row.amount, row.currency)}</td><td><span class="status ${row.status === "Received" ? "good" : "gold"}">${escapeHtml(row.status || "Pending")}</span></td><td>${escapeHtml(row.notes || "—")}</td><td><div class="row-actions"><button class="text-btn" data-edit-revenue="${row.id}">Manage</button><button class="text-btn danger" data-delete-revenue="${row.id}">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="7"><div class="empty"><span class="empty-icon">◈</span><p>No revenue entries yet.</p></div></td></tr>`}</tbody></table></div></section>`;
  document.getElementById("add-revenue").onclick = () => openRecordDialog("revenue");
  content.querySelectorAll("[data-edit-revenue]").forEach(button => button.onclick = () => openRecordDialog("revenue", rows.find(row => row.id === button.dataset.editRevenue)));
  content.querySelectorAll("[data-delete-revenue]").forEach(button => button.onclick = () => deleteRecord("revenue", button.dataset.deleteRevenue));
  document.getElementById("revenue-search").addEventListener("input", filterTable);
}
function renderSalaries() {
  if (!isFounder() || previewing()) return;
  const rows = state.salaries.slice().sort((a, b) => String(b.payMonth || "").localeCompare(String(a.payMonth || "")));
  const month = localDate().slice(0, 7);
  const thisMonth = rows.filter(row => row.payMonth === month);
  const pending = thisMonth.filter(row => row.status === "Pending");
  const paid = thisMonth.filter(row => row.status === "Paid");
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">CONFIDENTIAL FINANCE</p><h2>Salaries</h2><p>Private payroll records. Only founders can access this page.</p></div><button class="btn primary" id="add-salary">＋ Add salary</button></div>
    <div class="metric-grid mini-metrics">${metricCard("Payroll this month", formatCurrencyTotals(thisMonth), "All recorded salaries", "▣")}${metricCard("Paid this month", formatCurrencyTotals(paid), "Completed payments", "✓")}${metricCard("Pending this month", formatCurrencyTotals(pending), "Awaiting payment", "◷")}</div>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">PAYROLL</p><h3>Salary records</h3></div><label class="search-wrap"><span>⌕</span><input id="salary-search" placeholder="Search salaries"></label></div><div class="table-wrap"><table><thead><tr><th>TEAM MEMBER</th><th>PAY MONTH</th><th>SALARY</th><th>STATUS</th><th>PAID DATE</th><th>NOTES</th><th></th></tr></thead><tbody>${rows.length ? rows.map(row => `<tr><td><b>${escapeHtml(row.employeeName || displayName(row.employeeId))}</b></td><td>${escapeHtml(row.payMonth || "—")}</td><td>${formatMoney(row.amount, row.currency)}</td><td><span class="status ${row.status === "Paid" ? "good" : "gold"}">${escapeHtml(row.status || "Pending")}</span></td><td>${formatDate(row.paidDate)}</td><td>${escapeHtml(row.notes || "—")}</td><td><div class="row-actions"><button class="text-btn" data-edit-salary="${row.id}">Manage</button><button class="text-btn danger" data-delete-salary="${row.id}">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="7"><div class="empty"><span class="empty-icon">▣</span><p>No salary records yet.</p></div></td></tr>`}</tbody></table></div></section>`;
  document.getElementById("add-salary").onclick = () => openRecordDialog("salary");
  content.querySelectorAll("[data-edit-salary]").forEach(button => button.onclick = () => openRecordDialog("salary", rows.find(row => row.id === button.dataset.editSalary)));
  content.querySelectorAll("[data-delete-salary]").forEach(button => button.onclick = () => deleteRecord("salaries", button.dataset.deleteSalary));
  document.getElementById("salary-search").addEventListener("input", filterTable);
}

function renderPerformance() {
  const founder = isFounder() && !previewing();
  const members = founder ? state.users.filter(user => user.role !== "founder") : [currentProfile()];
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">GROWTH & IMPACT</p><h2>${founder ? "Team performance" : "My performance"}</h2><p>${founder ? "A transparent view of attendance, outreach and appointment outcomes." : "Your personal activity and sales outcomes."}</p></div></div>
    <section class="panel"><div class="panel-heading"><div><p class="eyebrow">PERFORMANCE REPORT</p><h3>${founder ? "Team members" : escapeHtml(currentProfile().displayName || "Personal report")}</h3></div></div><div class="table-wrap"><table><thead><tr>${founder ? "<th>TEAM MEMBER</th>" : ""}<th>ATTENDANCE DAYS</th><th>CONNECTIONS</th><th>FOLLOW-UPS</th><th>REPLIES</th><th>POSITIVE</th><th>MEETINGS COMPLETED</th></tr></thead><tbody>${members.map(member => {
      const uid = member.uid;
      const leads = state.leads.filter(item => item.assignedTo === uid);
      const attendance = state.attendance.filter(item => item.employeeId === uid && (item.checkIn || item.status === "Present")).length;
      return `<tr>${founder ? `<td><div class="person-cell"><span class="avatar soft">${escapeHtml((member.displayName || "?").charAt(0).toUpperCase())}</span><span><b>${escapeHtml(member.displayName || "Unnamed")}</b><small>${escapeHtml(roleLabel(member))}</small></span></div></td>` : ""}<td>${attendance}</td><td>${leads.reduce((sum, item) => sum + Number(item.connectionRequests || 0), 0)}</td><td>${leads.reduce((sum, item) => sum + Number(item.followUps || 0), 0)}</td><td>${leads.reduce((sum, item) => sum + Number(item.replies || 0), 0)}</td><td>${leads.reduce((sum, item) => sum + Number(item.positiveResponses || 0), 0)}</td><td>${leads.filter(item => item.status === "Appointment Completed").length}</td></tr>`;
    }).join("") || `<tr><td colspan="7"><div class="empty">Performance data will appear as work is recorded.</div></td></tr>`}</tbody></table></div></section>
    <div class="report-note"><span>ⓘ</span> Reports summarize records currently stored in the shared workspace. They do not include targets or externally imported activity.</div>`;
}

function renderProfile() {
  const profile = state.profile;
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">YOUR ACCOUNT</p><h2>Personal profile</h2><p>Update permitted contact details. Contact a founder to change your role or permissions.</p></div></div>
    <div class="profile-layout"><section class="profile-card"><span class="profile-avatar">${escapeHtml((profile.displayName || "A").charAt(0).toUpperCase())}</span><h3>${escapeHtml(profile.displayName || "Team member")}</h3><p>${escapeHtml(roleLabel(profile))} · ${escapeHtml(profile.department || "Aalign Inc.")}</p><span class="status good">Active account</span></section>
    <section class="panel profile-form-panel"><div class="panel-heading"><div><p class="eyebrow">PERSONAL DETAILS</p><h3>Profile information</h3></div></div><form id="profile-form" class="profile-form"><label>Full name<input name="displayName" required maxlength="100" value="${escapeHtml(profile.displayName || "")}"></label><label>Email address<input value="${escapeHtml(profile.email || state.user.email || "")}" disabled></label><label>Phone<input name="phone" type="tel" maxlength="40" value="${escapeHtml(profile.phone || "")}"></label><label>Department<input value="${escapeHtml(profile.department || "")}" disabled></label><div class="profile-buttons"><button class="btn primary" type="submit">Save profile</button><button class="btn secondary" type="button" id="reset-password">Send password reset</button></div></form></section></div>`;
  document.getElementById("profile-form").onsubmit = async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await updateDoc(doc(db, "users", state.user.uid), { displayName: data.displayName.trim(), phone: data.phone.trim(), updatedAt: serverTimestamp() });
      state.profile.displayName = data.displayName.trim(); state.profile.phone = data.phone.trim();
      document.getElementById("user-name").textContent = state.profile.displayName;
      notify("Your profile has been updated.");
    } catch (error) { reportError(error, "Could not save your profile."); }
  };
  document.getElementById("reset-password").onclick = async () => {
    try { await sendPasswordResetEmail(auth, state.user.email); notify("Password reset email sent."); }
    catch (error) { reportError(error, "Could not send password reset email."); }
  };
}
function renderSettings() {
  const settings = state.settings;
  content.innerHTML = `<div class="page-intro"><div><p class="eyebrow">WORKSPACE ADMINISTRATION</p><h2>Company settings</h2><p>Manage your workspace identity and review the access model.</p></div></div>
    <div class="settings-grid"><section class="panel"><div class="panel-heading"><div><p class="eyebrow">COMPANY PROFILE</p><h3>Workspace details</h3></div></div><form id="settings-form" class="profile-form"><label>Company name<input name="name" maxlength="120" value="${escapeHtml(settings.name || "Aalign Inc.")}" required></label><label>Company website<input name="website" type="url" value="${escapeHtml(settings.website || "")}" placeholder="https://"></label><label>Primary timezone<input name="timezone" value="${escapeHtml(settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone)}"></label><button class="btn primary" type="submit">Save settings</button></form></section>
    <section class="panel access-panel"><div class="panel-heading"><div><p class="eyebrow">ACCESS & SECURITY</p><h3>Role-based access</h3></div></div><div class="security-item"><span class="security-icon">✦</span><div><b>Founders</b><p>Hooriya Hamayun and Hareem Zulfiqar have company-wide access. Founder identities must be provisioned in Firebase; they are never assigned automatically.</p></div></div><div class="security-item"><span class="security-icon">♙</span><div><b>Team accounts</b><p>Employee and intern access is limited to assigned records and the permissions enabled for their account.</p></div></div><div class="security-item"><span class="security-icon">⌑</span><div><b>Data protection</b><p>Firestore rules enforce record ownership and role boundaries. Never place service-account keys in this web folder.</p></div></div><button class="btn secondary" id="security-docs">View setup guide</button></section></div>`;
  document.getElementById("settings-form").onsubmit = async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try { await setDoc(doc(db, "settings", "company"), { ...data, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true }); notify("Company settings saved."); }
    catch (error) { reportError(error, "Could not save company settings."); }
  };
  document.getElementById("security-docs").onclick = () => notify("See README.md in the project folder for Firebase setup and deployment steps.");
}

function filterTable(event) {
  const term = event.target.value.toLowerCase();
  content.querySelectorAll("tbody tr").forEach(row => row.classList.toggle("hidden", !row.textContent.toLowerCase().includes(term)));
}
function fieldsFor(type, record = {}) {
  const team = state.users.filter(user => user.role !== "founder");
  const options = (values, selected) => `<option value="">Select…</option>${values.map(value => `<option value="${escapeHtml(value.value)}" ${value.value === selected ? "selected" : ""}>${escapeHtml(value.label)}</option>`).join("")}`;
  const text = (key, label, value, type = "text", required = false, extra = "") => field(key, label, `<input name="${key}" type="${type}" value="${escapeHtml(value || "")}" ${required ? "required" : ""} ${extra}>`);
  const select = (key, label, value, values, required = false) => field(key, label, `<select name="${key}" ${required ? "required" : ""}>${options(values.map(item => typeof item === "string" ? { value: item, label: item } : item), value)}</select>`);
  const area = (key, label, value, extra = "") => field(key, label, `<textarea name="${key}" rows="3" ${extra}>${escapeHtml(value || "")}</textarea>`, true);
  const currencies = ["PKR", "USD", "GBP", "EUR", "AED", "SAR"];
  if (type === "revenue") {
    return [
      text("date", "Revenue date", record.date || localDate(), "date", true),
      text("source", "Source / client", record.source, "text", true, 'maxlength="120"'),
      select("category", "Category", record.category || "Sales", ["Sales", "Services", "Product", "Other"], true),
      text("amount", "Amount", record.amount, "number", true, 'min="0" step="0.01"'),
      select("currency", "Currency", record.currency || "PKR", currencies, true),
      select("status", "Status", record.status || "Received", ["Received", "Pending"], true),
      area("notes", "Notes", record.notes, 'maxlength="3000"')
    ].join("");
  }
  if (type === "salary") {
    const members = team.map(user => ({ value: user.uid, label: `${user.displayName || user.email} · ${roleLabel(user)}` }));
    return [
      select("employeeId", "Team member", record.employeeId, members, true),
      text("payMonth", "Pay month", record.payMonth || localDate().slice(0, 7), "month", true),
      text("amount", "Monthly salary", record.amount, "number", true, 'min="0" step="0.01"'),
      select("currency", "Currency", record.currency || "PKR", currencies, true),
      select("status", "Payment status", record.status || "Pending", ["Pending", "Paid"], true),
      text("paidDate", "Paid date", record.paidDate || "", "date"),
      area("notes", "Notes", record.notes, 'maxlength="3000"')
    ].join("");
  }
  if (type === "attendance") {
    const memberOptions = team.map(user => ({ value: user.uid, label: `${user.displayName || user.email} · ${roleLabel(user)}` }));
    return [
      select("employeeId", "Team member", record.employeeId, memberOptions, true),
      text("date", "Date", record.date || localDate(), "date", true),
      select("status", "Attendance status", record.status || "Present", ["Present", "Absent", "Late", "Half Day", "Leave"], true),
      text("checkIn", "Check-in", record.checkIn || "", "time"),
      text("checkOut", "Check-out", record.checkOut || "", "time"),
      area("notes", "Notes", record.notes)
    ].join("");
  }
  if (type === "sales") {
    const isMember = !isFounder();
    const editableOnly = isMember ? [
      select("status", "Lead status", record.status || "New Lead", statuses, true),
      text("connectionRequests", "Connection requests", record.connectionRequests || 0, "number", false, 'min="0" step="1"'),
      text("followUps", "Follow-ups", record.followUps || 0, "number", false, 'min="0" step="1"'),
      text("replies", "Replies", record.replies || 0, "number", false, 'min="0" step="1"'),
      text("positiveResponses", "Positive responses", record.positiveResponses || 0, "number", false, 'min="0" step="1"'),
      text("followUpDate", "Next follow-up", record.followUpDate || "", "date"),
      text("appointmentDate", "Appointment date & time", record.appointmentDate || "", "datetime-local"),
      select("appointmentOutcome", "Appointment outcome", record.appointmentOutcome || "", ["Scheduled", "Completed", "No-show", "Cancelled"]),
      area("notes", "Notes", record.notes, 'maxlength="3000"')
    ] : [
      text("name", "Lead name", record.name, "text", true),
      text("linkedin", "LinkedIn profile", record.linkedin, "url"),
      text("company", "Company name", record.company),
      text("companyLinkedin", "Company LinkedIn page", record.companyLinkedin, "url"),
      text("website", "Company website", record.website, "url"),
      select("assignedTo", "Assigned intern / employee", record.assignedTo, team.map(user => ({ value: user.uid, label: `${user.displayName || user.email} · ${roleLabel(user)}` }))),
      select("status", "Lead status", record.status || "New Lead", statuses, true),
      text("connectionRequests", "Connection requests", record.connectionRequests || 0, "number", false, 'min="0" step="1"'),
      text("followUps", "Follow-ups", record.followUps || 0, "number", false, 'min="0" step="1"'),
      text("replies", "Replies", record.replies || 0, "number", false, 'min="0" step="1"'),
      text("positiveResponses", "Positive responses", record.positiveResponses || 0, "number", false, 'min="0" step="1"'),
      text("followUpDate", "Next follow-up date", record.followUpDate || "", "date"),
      text("appointmentDate", "Appointment date & time", record.appointmentDate || "", "datetime-local"),
      select("appointmentOutcome", "Appointment outcome", record.appointmentOutcome || "", ["Scheduled", "Completed", "No-show", "Cancelled"]),
      area("notes", "Notes", record.notes, 'maxlength="3000"')
    ];
    return editableOnly.join("");
  }
  if (type === "marketing") {
    const teamOptions = team.map(user => ({ value: user.uid, label: `${user.displayName || user.email} · ${roleLabel(user)}` }));
    const allowed = isFounder()
      ? [text("title", "Content title", record.title, "text", true), select("platform", "Channel", record.platform, ["Instagram", "LinkedIn Company Page", "CMO Profile", "CTO Profile"], true), select("assignedTo", "Assigned to", record.assignedTo, teamOptions), text("scheduledAt", "Scheduled date & time", record.scheduledAt, "datetime-local", true), select("status", "Status", record.status || "Idea", ["Idea", "In Progress", "Ready", "Scheduled", "Published"], true), text("publishedUrl", "Published URL", record.publishedUrl, "url"), area("notes", "Notes", record.notes, 'maxlength="3000"')]
      : [select("status", "Status", record.status || "Idea", ["Idea", "In Progress", "Ready", "Scheduled", "Published"], true), text("publishedUrl", "Published URL", record.publishedUrl, "url"), area("notes", "Notes", record.notes, 'maxlength="3000"')];
    return allowed.join("");
  }
  return "";
}
function field(key, label, input, full = false) {
  return `<label class="form-field ${full ? "full" : ""}">${escapeHtml(label)}${input}</label>`;
}
function openRecordDialog(type, record = null) {
  if (previewing() || (["revenue", "salary"].includes(type) && !isFounder())) return;
  const collectionName = type === "sales" ? "leads" : type === "salary" ? "salaries" : type;
  state.editingId = record?.id || null;
  const isEdit = Boolean(record);
  const title = { sales: "lead", marketing: "content task", revenue: "revenue entry", salary: "salary record" }[type] || "attendance record";
  document.getElementById("dialog-title").textContent = `${isEdit ? (isFounder() ? "Manage" : "Update") : "Add"} ${title}`;
  const fields = document.getElementById("dialog-fields");
  fields.innerHTML = fieldsFor(type, record || {});
  const form = document.getElementById("record-form");
  form.dataset.collection = collectionName;
  form.dataset.type = type;
  form.dataset.existing = isEdit ? "true" : "false";
  if (!isFounder() && isEdit) fields.querySelectorAll("input,select,textarea").forEach(input => {
    if (input.name === "name" || input.name === "linkedin" || input.name === "company" || input.name === "companyLinkedin" || input.name === "website") input.disabled = true;
  });
  if (isFounder() && type === "attendance" && !record) fields.querySelector('[name="employeeId"]').value = "";
  recordDialog.showModal();
}
async function saveRecord(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const type = form.dataset.type;
  const collectionName = form.dataset.collection;
  const existing = form.dataset.existing === "true";
  if (previewing() || (["revenue", "salary"].includes(type) && !isFounder())) return;
  try {
    if (type === "attendance") {
      data.employeeName = displayName(data.employeeId);
      if (!isFounder()) { data.employeeId = state.user.uid; data.employeeName = state.profile.displayName || state.user.email; }
    }
    if (type === "sales" || type === "marketing") {
      ["connectionRequests", "followUps", "replies", "positiveResponses"].forEach(key => { if (key in data) data[key] = Number(data[key] || 0); });
      if (type === "sales" && !isFounder() && state.editingId) delete data.assignedTo;
      if (type === "marketing" && !isFounder() && state.editingId) delete data.assignedTo;
    }
    if (type === "revenue" || type === "salary") data.amount = Number(data.amount);
    if (type === "salary") data.employeeName = displayName(data.employeeId);
    data.updatedAt = serverTimestamp();
    if (existing) await updateDoc(doc(db, collectionName, state.editingId), data);
    else await addDoc(collection(db, collectionName), { ...data, createdAt: serverTimestamp() });
    recordDialog.close(); notify(existing ? "Record updated." : "Record added.");
  } catch (error) { reportError(error, "Could not save the record."); }
}
async function deleteRecord(collectionName, id) {
  if (!isFounder() || !confirm("Delete this record permanently? This cannot be undone.")) return;
  try { await deleteDoc(doc(db, collectionName, id)); notify("Record deleted."); }
  catch (error) { reportError(error, "Could not delete the record."); }
}

function openAccountDialog(member = null) {
  const form = document.getElementById("account-form");
  form.dataset.uid = member?.uid || "";
  document.getElementById("account-dialog-title").textContent = member ? "Manage team account" : "Add team member";
  form.querySelector('button[type="submit"]').textContent = member ? "Save account" : "Create account";
  const permissions = permissionPages.map(permission => `<label class="check-option"><input type="checkbox" name="permissions" value="${permission}" ${(member?.permissions || (permission === "profile" ? ["profile"] : [])).includes(permission) ? "checked" : ""}><span>${escapeHtml(pageInfo[permission][0])}</span></label>`).join("");
  document.getElementById("account-fields").innerHTML = `
    ${field("displayName", "Full name", `<input name="displayName" required maxlength="100" value="${escapeHtml(member?.displayName || "")}">`)}
    ${field("email", "Work email", `<input name="email" type="email" required value="${escapeHtml(member?.email || "")}" ${member ? "disabled" : ""}>`)}
    ${field("department", "Department", `<select name="department" required><option value="">Select…</option>${["Management", "Sales", "Marketing", "Technology", "Operations", "Other"].map(value => `<option ${member?.department === value ? "selected" : ""}>${value}</option>`).join("")}</select>`)}
    ${field("role", "Team role", `<select name="role"><option value="employee" ${member?.role !== "intern" ? "selected" : ""}>Employee</option><option value="intern" ${member?.role === "intern" ? "selected" : ""}>Intern</option></select>`)}
    ${field("phone", "Phone (optional)", `<input name="phone" type="tel" maxlength="40" value="${escapeHtml(member?.phone || "")}">`)}
    ${field("active", "Account status", `<select name="active"><option value="true" ${member?.active !== false ? "selected" : ""}>Active</option><option value="false" ${member?.active === false ? "selected" : ""}>Inactive</option></select>`)}
    <fieldset class="permissions-field full"><legend>Permissions</legend><div class="check-grid">${permissions}</div><small>These permissions also control access in Firestore security rules.</small></fieldset>
    ${member ? `<div class="full password-reset-row"><span>Forgotten password? Send a reset email after saving.</span><button type="button" class="text-btn" id="send-member-reset">Send reset email</button></div>` : `<p class="full form-hint">A password setup email will be sent after the account is created.</p>`}
  `;
  if (member) document.getElementById("send-member-reset").onclick = async () => {
    try { await sendPasswordResetEmail(auth, member.email); notify("Password reset email sent."); }
    catch (error) { reportError(error, "Could not send password reset email."); }
  };
  accountDialog.showModal();
}
async function saveAccount(event) {
  event.preventDefault();
  if (!isFounder()) return;
  const form = event.currentTarget;
  const fd = new FormData(form);
  const profile = {
    displayName: String(fd.get("displayName")).trim(),
    email: String(fd.get("email") || "").trim().toLowerCase(),
    role: String(fd.get("role")),
    department: String(fd.get("department")),
    phone: String(fd.get("phone") || "").trim(),
    active: fd.get("active") === "true",
    permissions: fd.getAll("permissions").map(String)
  };
  const uid = form.dataset.uid;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (uid) {
      const updateTeamMember = httpsCallable(functions, "updateTeamMember");
      await updateTeamMember({ uid, profile });
      notify("Team account updated.");
    } else {
      const createTeamMember = httpsCallable(functions, "createTeamMember");
      const result = await createTeamMember({ profile });
      try {
        await sendPasswordResetEmail(auth, profile.email);
        notify("Account created. Password setup email sent.");
      } catch (emailError) {
        console.error("Account created but password email failed", emailError);
        notify(`Account created, but password email failed (${emailError.code || "email error"}). Use Manage to resend it.`, true);
      }
      console.info("Created team member account", result.data.uid);
    }
    accountDialog.close();
  } catch (error) { reportError(error, "Could not save the team account."); }
  finally { button.disabled = false; }
}

function reportError(error, message) {
  console.error(message, error);
  const suffix = error?.code === "permission-denied" ? " Access denied by Firestore security rules." : "";
  notify(`${message}${suffix}`, true);
}

if (!configReady) ensureLiveConfig();
