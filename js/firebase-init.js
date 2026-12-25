// Firebase 연동 + 비밀번호 입장 화면 제어.
// 외부 CDN(gstatic.com)이 특정 네트워크/확장 프로그램에서 차단되거나 404가
// 나는 경우가 있어서, Firebase 공식 SDK 파일(12.19.0 버전의 firebase-app/
// firebase-auth/firebase-firestore)을 gstatic.com에서 받아 js/vendor/에 그대로
// 넣어두었습니다(파일 안의 firebase-app.js 불러오는 주소만 이 폴더 기준으로
// 바꿨어요). 외부 요청 없이 저장소 안의 파일만으로 동작합니다.
import {
  initializeApp
} from "./vendor/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from "./vendor/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot
} from "./vendor/firebase-firestore.js";

const AUTH_EMAIL = window.FIREBASE_AUTH_EMAIL;
const ADMIN_EMAIL = window.FIREBASE_ADMIN_EMAIL;
const BLOCKS_COLLECTION = "blocks";
// 카드 원본과 별도로, 제목/소속 카테고리/정렬용 년월만 담은 가벼운 사본.
// 공유 링크의 배경을 장식할 때 "같은 1차 카테고리의 카드 제목들"만 필요하고
// 본문/이미지는 전혀 필요 없어서, 누구나 읽을 수 있게 이 목록만 따로 열어둔다
// (카드 원본 문서는 shared == true인 것 하나만 여전히 비로그인으로 읽힌다).
const PREVIEWS_COLLECTION = "cardPreviews";

// ---------- 비밀번호 입장 화면 DOM ----------
const loadingView = document.getElementById("loadingView");
const authGate = document.getElementById("authGate");
const guestErrorView = document.getElementById("guestErrorView");
const appRoot = document.getElementById("app");
const passwordInput = document.getElementById("authPasswordInput");
const authError = document.getElementById("authError");
const submitBtn = document.getElementById("authSubmitBtn");

// ---------- 공유 링크(게스트) ----------
// ?card=<블록 id>로 들어온 경우, 로그인 없이 그 카드 하나만 딤+모달로 보여준다.
// 이 카드는 Firestore 보안 규칙에서 shared == true일 때만 비로그인 읽기가
// 허용되도록 따로 열어둬야 한다(콘솔에서 규칙 설정 필요).
const SHARED_CARD_ID = new URLSearchParams(location.search).get("card");

function showFatalError(message) {
  console.error("[Lookbook] " + message);
  loadingView.hidden = true;
  authGate.classList.remove("hidden");
  authError.textContent = message;
  authError.classList.remove("hidden");
}

let app, auth, db;
try {
  app = initializeApp(window.FIREBASE_CONFIG);
  auth = getAuth(app);
  db = getFirestore(app);
} catch (err) {
  showFatalError(
    "Firebase 초기화에 실패했습니다. js/firebase-config.js의 값을 다시 확인해주세요. (" +
      (err && err.message ? err.message : err) +
      ")"
  );
  throw err;
}

async function signIn(password) {
  await setPersistence(auth, browserLocalPersistence);
  await signInWithEmailAndPassword(auth, AUTH_EMAIL, password);
}

async function logout() {
  // 관리자 세션도 같이 로그아웃해서, 다음에 다시 입장했을 때 비밀번호도
  // 입력하지 않았는데 관리자 모드로 남아있는 일이 없게 한다.
  await signOut(auth);
  if (adminAuth) {
    try {
      await signOut(adminAuth);
    } catch (err) {
      console.error("[Lookbook] 관리자 세션 로그아웃 실패:", err);
    }
  }
}

function subscribeBlocks(callback) {
  return onSnapshot(collection(db, BLOCKS_COLLECTION), (snapshot) => {
    callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
  });
}

// ---------- 관리자 계정(쓰기 전용) ----------
// 카드 저장/삭제는 이 별도의 관리자 계정 세션을 통해서만 나간다. 위 공용
// 계정(auth/db)과는 완전히 분리된 두 번째 Firebase 앱 인스턴스라서, 관리자
// 모드가 아닐 때는 이 세션이 로그인되어 있지 않고, Firestore 보안 규칙이
// 이 계정(ADMIN_EMAIL)에게만 쓰기를 허용하도록 되어 있으면 개발자 도구로
// 저장 함수를 직접 호출해도 Firestore가 거부한다. 새로고침해도 관리자
// 모드가 유지되도록 이 세션도 브라우저에 저장해둔다.
let adminApp, adminAuth, adminDb;
try {
  adminApp = initializeApp(window.FIREBASE_CONFIG, "admin");
  adminAuth = getAuth(adminApp);
  adminDb = getFirestore(adminApp);
} catch (err) {
  console.error("[Lookbook] 관리자 계정용 보조 앱 초기화에 실패했어요:", err);
}

function isAdminUser(user) {
  return !!user && !!ADMIN_EMAIL && user.email === ADMIN_EMAIL && user.emailVerified === true;
}

// 관리자 모드는 구글 로그인으로만 들어간다. 구글 계정은 아무나 가지고 있으니,
// 로그인에 성공했더라도 그 계정이 관리자(ADMIN_EMAIL)가 아니면 바로 로그아웃시킨다.
// (setPersistence를 여기서 부르지 않는 건 일부러다 — 팝업은 클릭 직후에 열려야
// 브라우저가 막지 않는데, 그 앞에 비동기 작업이 끼면 막힐 수 있다. 브라우저용
// getAuth의 기본 저장 방식이 이미 새로고침해도 유지되는 방식이다.)
async function loginAdminWithGoogle() {
  if (!adminAuth || !ADMIN_EMAIL) {
    console.error("[Lookbook] 관리자 계정이 설정되지 않았어요. firebase-config.js의 FIREBASE_ADMIN_EMAIL을 확인해주세요.");
    return { ok: false, code: "admin/not-configured" };
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ login_hint: ADMIN_EMAIL, prompt: "select_account" });
    const result = await signInWithPopup(adminAuth, provider);
    if (!isAdminUser(result.user)) {
      await signOut(adminAuth);
      return { ok: false, code: "admin/not-admin" };
    }
    return { ok: true };
  } catch (err) {
    console.error("[Lookbook] 관리자 로그인 실패:", err && err.code, err);
    return { ok: false, code: err && err.code };
  }
}

async function logoutAdmin() {
  if (!adminAuth) return;
  try {
    await signOut(adminAuth);
  } catch (err) {
    console.error("[Lookbook] 관리자 로그아웃에 실패했어요:", err);
  }
}

// 관리자 로그인은 마지막으로 접속한 때부터 90일이 지나면 자동으로 풀린다(그 안에
// 다시 들어오면 그때부터 90일을 새로 센다). 로그인 자체는 Firebase가 기기에 보관하고,
// 여기서는 "마지막 접속 시각"만 따로 적어둔다. 편의/방치 방지용일 뿐 보안 장치가
// 아니다 — 실제 쓰기 권한은 Firestore 보안 규칙이 막는다. 저장 이름에 사이트 이름을
// 넣은 건, 같은 github.io 주소 아래의 다른 사이트와 기간이 섞이지 않게 하려는 것.
const ADMIN_LAST_SEEN_KEY = "lookbook.admin.lastSeen";
const ADMIN_LOGIN_DAYS = 90;
const adminLoginStore = {
  since() {
    try {
      const v = Number(localStorage.getItem(ADMIN_LAST_SEEN_KEY));
      return v > 0 ? v : 0;
    } catch (e) {
      return 0;
    }
  },
  expired() {
    const t = this.since();
    return t > 0 && Date.now() - t >= ADMIN_LOGIN_DAYS * 86400000;
  },
  start() {
    try {
      localStorage.setItem(ADMIN_LAST_SEEN_KEY, String(Date.now()));
    } catch (e) {}
  },
  clear() {
    try {
      localStorage.removeItem(ADMIN_LAST_SEEN_KEY);
    } catch (e) {}
  }
};

// app.js가 이 이벤트를 늦게 구독하더라도 놓치지 않도록, 마지막 상태를
// window에도 같이 남겨둔다(app.js는 구독 직후 이 값으로 한 번 동기화한다).
window.__adminAuthState = null; // null = 아직 확인 전

// 탭을 열어 둔 채 며칠이 지난 경우를 위해, 화면이 다시 보일 때도 확인한다.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !adminAuth || !adminAuth.currentUser) return;
  if (adminLoginStore.expired()) signOut(adminAuth).catch(() => {});
  else adminLoginStore.start();
});
if (adminAuth) {
  onAuthStateChanged(adminAuth, (user) => {
    // 관리자 계정이 아닌 구글 계정이 (직접 SDK를 불러 로그인하는 식으로) 이
    // 세션에 들어와 있어도 관리자 모드로 보이지 않게 하고, 세션도 걷어낸다.
    if (user && !isAdminUser(user)) {
      signOut(adminAuth).catch(() => {});
      user = null;
    }
    if (user && adminLoginStore.expired()) {
      signOut(adminAuth).catch(() => {});
      user = null;
    }
    if (user) {
      adminLoginStore.start();
      // 브라우저의 저장 공간 정리로 로그인이 지워지지 않도록 "이 사이트 데이터는
      // 보존해 달라"고 요청한다(브라우저가 거절해도 문제는 없다).
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } else {
      adminLoginStore.clear();
    }
    window.__adminAuthState = !!user;
    window.dispatchEvent(new CustomEvent("admin-auth-changed", { detail: { isAdmin: !!user } }));
  });
}

// merge: true로 저장한다 — To Do 표의 체크박스(todoDone)처럼 카드 수정창이
// 다루지 않는 필드도 따로 저장될 수 있는데, merge 없이 통째로 덮어쓰면
// 카드 수정창에서 다른 내용을 저장할 때마다 그 필드가 같이 지워져버린다.
function buildPreview(block) {
  return {
    title: block.title,
    subcategoryId: block.subcategoryId,
    year: block.year ?? null,
    month: block.month ?? null,
    day: block.day ?? null,
    order: typeof block.order === "number" ? block.order : null
  };
}

async function saveBlock(block) {
  await setDoc(doc(adminDb, BLOCKS_COLLECTION, block.id), block, { merge: true });
  // todoDone/shared 같은 부분 저장(title이 안 들어있음)일 땐 미리보기 사본을
  // 건드리지 않는다 — title/subcategoryId가 undefined인 채로 덮어쓰면 안 되기 때문.
  if (block.title !== undefined && block.subcategoryId !== undefined) {
    await setDoc(doc(adminDb, PREVIEWS_COLLECTION, block.id), buildPreview(block), { merge: false });
  }
}

// 드래그로 순서를 바꿨을 때, 순서가 바뀐 카드들의 order만 본 문서에 합쳐 쓰고
// (나머지 필드는 건드리지 않는다) 미리보기 사본도 새 순서로 다시 쓴다. 넘겨받는
// 카드는 앱이 이미 들고 있는 전체 카드라 title/subcategoryId가 항상 들어있다.
async function saveBlockOrders(blocks) {
  await Promise.all(
    blocks.flatMap((block) => [
      setDoc(doc(adminDb, BLOCKS_COLLECTION, block.id), { order: block.order }, { merge: true }),
      setDoc(doc(adminDb, PREVIEWS_COLLECTION, block.id), buildPreview(block), { merge: false })
    ])
  );
}

async function removeBlock(block) {
  await deleteDoc(doc(adminDb, BLOCKS_COLLECTION, block.id));
  await deleteDoc(doc(adminDb, PREVIEWS_COLLECTION, block.id));
}

// ---------- 홈 화면 이미지 ----------
// 카드처럼 여러 문서가 아니라, 순서가 있는 배열 하나를 문서 하나(home/main)에
// 통째로 저장한다. 읽기는 공용 계정으로, 쓰기는 관리자 계정으로 나간다.
function subscribeHomeImages(callback) {
  return onSnapshot(doc(db, "home", "main"), (snap) => {
    callback(snap.exists() ? snap.data().items || [] : []);
  });
}

async function saveHomeImages(items) {
  await setDoc(doc(adminDb, "home", "main"), { items });
}

window.LookbookFirebase = {
  signIn,
  logout,
  subscribeBlocks,
  saveBlock,
  saveBlockOrders,
  removeBlock,
  subscribeHomeImages,
  saveHomeImages,
  loginAdminWithGoogle,
  logoutAdmin
};

// ---------- 비밀번호 입장 화면 동작 ----------
function showGate() {
  authGate.classList.remove("hidden");
  appRoot.classList.add("hidden");
}

function showApp() {
  authGate.classList.add("hidden");
  appRoot.classList.remove("hidden");
  window.dispatchEvent(new CustomEvent("firebase-ready"));
}

// 로그인 여부 확인이 너무 빨리 끝나면 로딩 화면(이미지 애니메이션 등)이
// 한 프레임 반짝이고 사라지는 것처럼 보일 수 있어서, 페이지가 열린 뒤
// 최소 1초는 로딩 화면이 보이도록 보장한다. 기준 시각(window.__pageLoadStart)은
// index.html의 아무것도 기다리지 않는 스크립트에서 미리 재둔 값이다.
const MIN_LOADING_MS = 1000;
function afterMinLoading(fn) {
  const elapsed = Date.now() - (window.__pageLoadStart || Date.now());
  const remaining = Math.max(0, MIN_LOADING_MS - elapsed);
  setTimeout(fn, remaining);
}

// 카드가 실제로 보인 다음(=위에서 guest-ready를 이미 쏜 다음) 배경 장식용으로
// 한 번만 가져온다. 카드 자체를 보여주는 것과는 별개라 실패해도 그냥 배경이
// 비어있는 채로 두면 되고, 로딩 화면을 더 기다리게 하지 않는다.
function loadGuestPreviews() {
  const unsubPreviews = onSnapshot(
    collection(db, PREVIEWS_COLLECTION),
    (snapshot) => {
      unsubPreviews();
      const previews = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      window.dispatchEvent(new CustomEvent("guest-previews-ready", { detail: { previews } }));
    },
    (err) => {
      console.error("[Lookbook] 공유 배경용 제목 목록 불러오기 실패:", err);
    }
  );
}

if (SHARED_CARD_ID) {
  // 공유 링크로 들어온 경우: 로그인 절차를 완전히 건너뛰고 그 카드 하나만
  // 비로그인으로 읽어본다. Firestore 규칙이 그 카드의 shared 필드를 보고
  // 허용/거부를 판단하므로, 여기서는 결과만 보고 화면을 나눈다.
  // (getDoc은 이 저장소에 번들된 firebase-bundle.js가 내보내지 않아서,
  // 문서 하나를 구독하는 onSnapshot으로 대신한다 — subscribeHomeImages와
  // 같은 방식이며, 첫 응답만 받고 바로 구독을 끊는다.)
  const unsubGuest = onSnapshot(
    doc(db, BLOCKS_COLLECTION, SHARED_CARD_ID),
    (snap) => {
      unsubGuest();
      afterMinLoading(() => {
        loadingView.hidden = true;
        if (snap.exists() && snap.data().shared === true) {
          window.dispatchEvent(new CustomEvent("guest-ready", { detail: { block: { id: snap.id, ...snap.data() } } }));
          loadGuestPreviews();
        } else {
          guestErrorView.classList.remove("hidden");
        }
      });
    },
    (err) => {
      console.error("[Lookbook] 공유 카드 불러오기 실패:", err);
      afterMinLoading(() => {
        loadingView.hidden = true;
        guestErrorView.classList.remove("hidden");
      });
    }
  );
} else {
  onAuthStateChanged(auth, (user) => {
    afterMinLoading(() => {
      loadingView.hidden = true;
      if (user) showApp();
      else showGate();
    });
  });
}

function describeAuthError(err) {
  const code = err && err.code;
  console.error("[Lookbook] 로그인 실패:", code, err);
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "비밀번호가 올바르지 않아요.";
    case "auth/unauthorized-domain":
      return "이 주소(도메인)가 Firebase에 승인되지 않았어요. Authentication → Settings → 승인된 도메인을 확인해주세요.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
      return "Firebase 설정 값(API 키)이 올바르지 않아요. js/firebase-config.js를 확인해주세요.";
    case "auth/operation-not-allowed":
      return "이메일/비밀번호 로그인이 꺼져 있어요. Authentication → Sign-in method에서 켜주세요.";
    case "auth/network-request-failed":
      return "네트워크 오류예요. 인터넷 연결을 확인해주세요.";
    case "auth/too-many-requests":
      return "시도가 너무 많아요. 잠시 후 다시 시도해주세요.";
    default:
      return `로그인에 실패했어요. (${code || (err && err.message) || "알 수 없는 오류"})`;
  }
}

async function tryLogin() {
  const password = passwordInput.value;
  if (!password) return;
  submitBtn.disabled = true;
  authError.classList.add("hidden");
  try {
    await signIn(password);
    passwordInput.value = "";
  } catch (err) {
    authError.textContent = describeAuthError(err);
    authError.classList.remove("hidden");
  } finally {
    submitBtn.disabled = false;
  }
}

submitBtn.addEventListener("click", tryLogin);
passwordInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") tryLogin();
});
