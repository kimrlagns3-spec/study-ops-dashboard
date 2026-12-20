// 데모 시드 데이터. 훈님이 실제로 검토·임장 중인 광주 매장 4곳을 예시로 사용하되,
// 인력·매출·민원·좌석 수치는 모두 화면 확인용 가상 데이터다.
import type {
  Attendance,
  CleaningLog,
  Complaint,
  KakaoMessage,
  KakaoTemplate,
  KioskSnapshot,
  Store,
} from "../shared/types";
import { kstDateKey } from "../shared/time";
import type { SeedData } from "./repository";

export function buildSeed(now: Date): SeedData {
  const workDate = kstDateKey(now);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const longAgo = new Date(now.getTime() - 30 * 24 * 60 * 60_000).toISOString();

  const stores: Store[] = [
    {
      id: 1,
      code: "bihuming-cheomdan",
      name: "비허밍 스터디카페 광주첨단점",
      shortName: "비허밍 첨단점",
      address: "광주 북구 첨단지구",
      totalSeats: 84,
      openHours: "24시간",
      kioskMode: "demo",
      webhookUrl: null,
      sortOrder: 1,
      createdAt: longAgo,
    },
    {
      id: 2,
      code: "mireu-geumho",
      name: "미르 스터디카페 금호점",
      shortName: "미르 금호점",
      address: "광주 서구 운천로 7 · 4층",
      totalSeats: 96,
      openHours: "24시간",
      kioskMode: "demo",
      webhookUrl: null,
      sortOrder: 2,
      createdAt: longAgo,
    },
    {
      id: 3,
      code: "gongbuin-cheomdan",
      name: "공부인 스터디카페 광주첨단센터",
      shortName: "공부인 첨단점",
      address: "광주 북구 첨단지구",
      totalSeats: 72,
      openHours: "24시간",
      kioskMode: "demo",
      webhookUrl: null,
      sortOrder: 3,
      createdAt: longAgo,
    },
    {
      id: 4,
      code: "myeongjak-imdong",
      name: "명작 스터디카페 임동점",
      shortName: "명작 임동점",
      address: "광주 북구 임동",
      totalSeats: 64,
      openHours: "24시간",
      kioskMode: "demo",
      webhookUrl: null,
      sortOrder: 4,
      createdAt: longAgo,
    },
  ];

  const attendance: Attendance[] = [
    // 비허밍 첨단점 — 총무·총무 아주머니 모두 출근
    {
      id: 1, storeId: 1, workDate, role: "manager", name: "정민수", phone: "010-0000-0001",
      status: "present", checkInAt: ago(47), checkOutAt: null, note: null, updatedAt: ago(47),
    },
    {
      id: 2, storeId: 1, workDate, role: "cleaner", name: "박순희", phone: "010-0000-0002",
      status: "present", checkInAt: ago(24), checkOutAt: null, note: null, updatedAt: ago(24),
    },
    // 미르 금호점 — 모두 출근
    {
      id: 3, storeId: 2, workDate, role: "manager", name: "김태영", phone: "010-0000-0003",
      status: "present", checkInAt: ago(41), checkOutAt: null, note: null, updatedAt: ago(41),
    },
    {
      id: 4, storeId: 2, workDate, role: "cleaner", name: "이정옥", phone: "010-0000-0004",
      status: "present", checkInAt: ago(18), checkOutAt: null, note: null, updatedAt: ago(18),
    },
    // 공부인 첨단점 — 총무 출근, 총무 아주머니 결근
    {
      id: 5, storeId: 3, workDate, role: "manager", name: "최유진", phone: "010-0000-0005",
      status: "present", checkInAt: ago(33), checkOutAt: null, note: null, updatedAt: ago(33),
    },
    {
      id: 6, storeId: 3, workDate, role: "cleaner", name: "한복순", phone: "010-0000-0006",
      status: "absent", checkInAt: null, checkOutAt: null, note: "대체 인력 확인 필요", updatedAt: ago(12),
    },
    // 명작 임동점 — 총무 출근, 총무 아주머니 정기 휴무
    {
      id: 7, storeId: 4, workDate, role: "manager", name: "오세훈", phone: "010-0000-0007",
      status: "present", checkInAt: ago(30), checkOutAt: null, note: null, updatedAt: ago(30),
    },
    {
      id: 8, storeId: 4, workDate, role: "cleaner", name: "김영자", phone: "010-0000-0008",
      status: "off", checkInAt: null, checkOutAt: null, note: "정기 휴무", updatedAt: ago(180),
    },
  ];

  const cleaning: CleaningLog[] = [
    {
      id: 1, storeId: 1, workDate, status: "done",
      areas: { reading: true, lounge: true, restroom: true, recycling: true },
      assignee: "박순희", startedAt: ago(22), completedAt: ago(9), updatedAt: ago(9),
    },
    {
      id: 2, storeId: 2, workDate, status: "done",
      areas: { reading: true, lounge: true, restroom: true, recycling: true },
      assignee: "이정옥", startedAt: ago(16), completedAt: ago(4.2), updatedAt: ago(4.2),
    },
    {
      id: 3, storeId: 3, workDate, status: "in_progress",
      areas: { reading: true, lounge: true, restroom: false, recycling: false },
      assignee: "최유진 (대체)", startedAt: ago(10), completedAt: null, updatedAt: ago(10),
    },
    {
      id: 4, storeId: 4, workDate, status: "done",
      areas: { reading: true, lounge: true, restroom: true, recycling: true },
      assignee: "오세훈 (대체)", startedAt: ago(28), completedAt: ago(1), updatedAt: ago(1),
    },
  ];

  const templates: KakaoTemplate[] = [
    {
      id: 1,
      title: "냉난방 불편",
      keywords: ["춥다", "추워", "덥다", "더워", "에어컨", "난방", "히터"],
      category: "hvac",
      template:
        "안녕하세요 {name}님, 스카이지 운영팀입니다. 냉난방이 불편하셨군요. 바로 확인해 조치하겠습니다. 좌석 온도 조절이 필요하시면 데스크로 말씀해 주세요.",
      enabled: true,
      updatedAt: ago(600),
    },
    {
      id: 2,
      title: "소음 안내",
      keywords: ["소음", "시끄러", "통화", "음악", "떠들"],
      category: "noise",
      template:
        "안녕하세요 {name}님, 불편을 드려 죄송합니다. 해당 좌석 바로 안내하겠습니다. 계속 소음이 있으면 이 채팅으로 알려주세요.",
      enabled: true,
      updatedAt: ago(600),
    },
    {
      id: 3,
      title: "결제·환불",
      keywords: ["결제", "환불", "이중결제", "카드", "입금"],
      category: "payment",
      template:
        "안녕하세요 {name}님, 결제 문의 확인했습니다. 결제 시각과 금액을 알려주시면 확인 후 환불 처리해 드리겠습니다.",
      enabled: true,
      updatedAt: ago(600),
    },
    {
      id: 4,
      title: "와이파이",
      keywords: ["와이파이", "인터넷", "wifi", "끊"],
      category: "wifi",
      template:
        "와이파이 불편을 드려 죄송합니다. 공유기 상태를 확인 중이니 잠시만 기다려 주세요. 재접속 후에도 같으면 다시 알려주세요.",
      enabled: true,
      updatedAt: ago(600),
    },
    {
      id: 5,
      title: "청결·분리수거",
      keywords: ["분리수거", "쓰레기", "청결", "냄새"],
      category: "facility",
      template: "불편을 드려 죄송합니다. 청소 담당자에게 바로 전달해 정리하겠습니다.",
      enabled: false,
      updatedAt: ago(600),
    },
  ];

  const reply1 =
    "안녕하세요 민트초코님, 스카이지 운영팀입니다. 냉난방이 불편하셨군요. 바로 확인해 조치하겠습니다. 좌석 온도 조절이 필요하시면 데스크로 말씀해 주세요.";
  const reply2 =
    "와이파이 불편을 드려 죄송합니다. 공유기 상태를 확인 중이니 잠시만 기다려 주세요. 재접속 후에도 같으면 다시 알려주세요.";
  const reply3 =
    "안녕하세요 첨단생님, 불편을 드려 죄송합니다. 해당 좌석 바로 안내하겠습니다. 계속 소음이 있으면 이 채팅으로 알려주세요.";
  const reply4 =
    "안녕하세요 임동주민님, 결제 문의 확인했습니다. 결제 시각과 금액을 알려주시면 확인 후 환불 처리해 드리겠습니다.";

  const complaints: Complaint[] = [
    {
      id: 1, storeId: 1, workDate, channel: "kakao", nickname: "민트초코", category: "hvac",
      message: "열람실 에어컨이 너무 추워요", status: "auto_replied", replyText: reply1, templateId: 1,
      createdAt: ago(15), updatedAt: ago(15),
    },
    {
      id: 2, storeId: 2, workDate, channel: "kakao", nickname: "금호러", category: "wifi",
      message: "와이파이가 자꾸 끊겨요", status: "auto_replied", replyText: reply2, templateId: 4,
      createdAt: ago(11), updatedAt: ago(11),
    },
    {
      id: 3, storeId: 3, workDate, channel: "kakao", nickname: "첨단생", category: "noise",
      message: "옆자리 통화 소리가 너무 시끄러워요", status: "auto_replied", replyText: reply3, templateId: 2,
      createdAt: ago(8), updatedAt: ago(8),
    },
    {
      id: 4, storeId: 4, workDate, channel: "kakao", nickname: "임동주민", category: "payment",
      message: "카드 결제가 두 번 됐어요 환불 부탁드려요", status: "resolved", replyText: reply4, templateId: 3,
      createdAt: ago(26), updatedAt: ago(20),
    },
    {
      id: 5, storeId: 2, workDate, channel: "kakao", nickname: "공시생A", category: "facility",
      message: "3층 정수기에서 물이 안 나와요", status: "received", replyText: null, templateId: null,
      createdAt: ago(6), updatedAt: ago(6),
    },
    {
      id: 6, storeId: 3, workDate, channel: "kakao", nickname: "밤샘러", category: "other",
      message: "사물함 비밀번호를 잊어버렸어요", status: "received", replyText: null, templateId: null,
      createdAt: ago(4), updatedAt: ago(4),
    },
  ];

  const messages: KakaoMessage[] = [
    {
      id: 1, storeId: 4, workDate, complaintId: 4, nickname: "임동주민", body: reply4,
      kind: "auto", templateId: 3, sentAt: ago(26),
    },
    {
      id: 2, storeId: 4, workDate, complaintId: 4, nickname: "임동주민",
      body: "결제 내역 확인 후 중복 결제분 환불 처리 완료했습니다. 이용해 주셔서 감사합니다.",
      kind: "manual", templateId: null, sentAt: ago(20),
    },
    {
      id: 3, storeId: 1, workDate, complaintId: 1, nickname: "민트초코", body: reply1,
      kind: "auto", templateId: 1, sentAt: ago(15),
    },
    {
      id: 4, storeId: 2, workDate, complaintId: 2, nickname: "금호러", body: reply2,
      kind: "auto", templateId: 4, sentAt: ago(11),
    },
    {
      id: 5, storeId: 3, workDate, complaintId: 3, nickname: "첨단생", body: reply3,
      kind: "auto", templateId: 2, sentAt: ago(8),
    },
  ];

  const snapshots: KioskSnapshot[] = [
    { id: 1, storeId: 1, workDate, capturedAt: ago(52), occupiedSeats: 52, totalSeats: 84, revenueToday: 412000, source: "demo" },
    { id: 2, storeId: 2, workDate, capturedAt: ago(51), occupiedSeats: 71, totalSeats: 96, revenueToday: 538000, source: "demo" },
    { id: 3, storeId: 3, workDate, capturedAt: ago(50), occupiedSeats: 38, totalSeats: 72, revenueToday: 286000, source: "demo" },
    { id: 4, storeId: 4, workDate, capturedAt: ago(49), occupiedSeats: 33, totalSeats: 64, revenueToday: 244000, source: "demo" },
  ];

  return { stores, attendance, cleaning, templates, complaints, snapshots, messages, settings: [] };
}
