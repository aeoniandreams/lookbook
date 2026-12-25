// Firebase 콘솔(https://console.firebase.google.com) > 프로젝트 설정 > 일반 >
// "내 앱" 섹션에서 웹 앱을 추가하면 아래와 같은 형태의 설정 값을 받을 수 있어요.
// 그 값을 그대로 이 자리에 붙여넣으면 됩니다.
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDwqT_kLLINGh1yxSTtUQoRyIdlfn8cvp4",
  authDomain: "lookbook-a4512.firebaseapp.com",
  projectId: "lookbook-a4512",
  storageBucket: "lookbook-a4512.firebasestorage.app",
  messagingSenderId: "697597192526",
  appId: "1:697597192526:web:90b00afaf6caef3740561f",
};

// 지인들이 입장 화면에서 입력할 "공용 비밀번호"는 Firebase Authentication에
// 이메일/비밀번호 사용자 한 명을 만들어서 관리해요. 그 사용자의 이메일 주소를
// 여기에 적어주세요. (이메일 자체는 화면에 노출되지 않고, 코드 안에서만 쓰여요)
// 이 계정은 "읽기 전용" 권한만 가져요 — Firestore 보안 규칙에서 쓰기는
// 아래 관리자 계정에게만 허용하도록 막아주세요.
window.FIREBASE_AUTH_EMAIL = "my.ae0niandreams@gmail.com";

// 관리자 모드는 비밀번호가 아니라 구글 로그인으로 들어가요. 사이드바 하단의
// 아이디를 누르면 안내창이 뜨고, LOGIN을 누르면 구글 로그인 창이 열려요. 아래
// 이메일의 구글 계정으로 로그인했을 때만 관리자 모드가 되고(다른 구글 계정은
// 바로 로그아웃돼요), 카드 저장/삭제도 전부 이 계정을 통해 나가요.
// 미리 해둬야 하는 것 (Firebase 콘솔):
//   1) Authentication > 로그인 방법(Sign-in method)에서 Google 사용 설정
//   2) Authentication > 설정 > 승인된 도메인에 사이트 주소(예: aeoniandreams.github.io) 추가
//   3) Firestore Database > 규칙(Rules)에 아래 내용 게시. 읽기는 공용 계정과 관리자
//      계정만 허용해서, 구글 로그인을 켠 뒤에도 아무 구글 계정으로 내용을 읽지 못하게 하고,
//      쓰기는 관리자 계정(이메일 인증된 구글 계정)에게만 허용해요.
//
//   rules_version = '2';
//   service cloud.firestore {
//     match /databases/{database}/documents {
//       function isMember() {
//         return request.auth != null
//           && request.auth.token.email in ["my.ae0niandreams@gmail.com", "baekchan126@gmail.com"];
//       }
//       function isAdmin() {
//         return request.auth != null
//           && request.auth.token.email == "baekchan126@gmail.com"
//           && request.auth.token.email_verified == true;
//       }
//       match /blocks/{blockId} {
//         allow get: if isMember() || resource.data.shared == true;
//         allow list: if isMember();
//         allow write: if isAdmin();
//       }
//       match /cardPreviews/{blockId} {
//         allow read: if true;
//         allow write: if isAdmin();
//       }
//       match /{document=**} {
//         allow read: if isMember();
//         allow write: if isAdmin();
//       }
//     }
//   }
window.FIREBASE_ADMIN_EMAIL = "baekchan126@gmail.com";
