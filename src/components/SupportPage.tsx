import { FormEvent, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Mail, Phone, Plus } from 'lucide-react';
import { fetchPublicNotices, fetchPublicQna, submitPublicQna } from '../lib/adminService';

interface NoticeItem {
  id: number;
  category: '공지' | '배송' | '혜택' | '안내';
  pinned?: boolean;
  title: string;
  date: string;
  views: number;
  content: string;
}

interface QnaItem {
  id: number;
  category: '배송' | '주문/결제' | '회원/포인트' | '교환/반품';
  title: string;
  author: string;
  date: string;
  status: 'answered' | 'pending';
  question: string;
  answer?: string;
}

const NOTICES: NoticeItem[] = [
  {
    id: 5,
    category: '공지',
    pinned: true,
    title: '멍득템 고객센터 운영시간 및 상담 채널 안내',
    date: '2026. 12. 01',
    views: 412,
    content:
      '평일 오전 9시부터 오후 6시까지 전화(070-4833-6890) 및 이메일(support@mung-deuktem.co.kr) 상담을 운영하고 있습니다. 점심시간(12:00~13:00) 및 주말·공휴일에 접수된 Q&A 문의는 다음 영업일 오전 중 순차적으로 답변드립니다.',
  },
  {
    id: 4,
    category: '배송',
    pinned: true,
    title: '평일 오후 2시 이전 주문 건 당일 출고 안내',
    date: '2026. 11. 18',
    views: 328,
    content:
      '평일 오후 2시 이전 결제 완료된 주문은 당일 오후 택배사로 출고됩니다. 제주 및 도서·산간 지역은 평균 1~2일 정도 추가 소요될 수 있습니다.',
  },
  {
    id: 3,
    category: '혜택',
    title: '신규 회원가입 웰컴 3,000P 지급 및 사용 기준 안내',
    date: '2026. 10. 25',
    views: 589,
    content:
      '신규 회원가입 시 3,000P가 즉시 지급되며, 결제 시 1P = 10원 기준으로 사용할 수 있습니다. 첫 주문 실결제 금액의 5%는 포인트로 자동 적립됩니다.',
  },
  {
    id: 2,
    category: '안내',
    title: '사료·간식 개봉 전 보관 및 유통기한 확인 안내',
    date: '2026. 09. 30',
    views: 214,
    content:
      '모든 제품은 직사광선을 피한 서늘한 곳에 밀봉 보관해 주세요. 제품 뒷면 또는 하단에 표기된 제조일자 및 유통기한을 수령 직후 확인하실 수 있습니다.',
  },
  {
    id: 1,
    category: '공지',
    title: '개인정보 보호 및 주문 정보 안전 관리 안내',
    date: '2026. 09. 05',
    views: 176,
    content:
      '회원의 연락처 및 배송지 정보는 비공개 영역에 분리 저장되며, 주문 처리와 배송 안내 목적 외에는 사용되지 않습니다.',
  },
];

const INITIAL_QNA: QnaItem[] = [
  {
    id: 6,
    category: '배송',
    title: '오늘 주문하면 언제 받을 수 있나요?',
    author: '김*득',
    date: '2026. 12. 14',
    status: 'answered',
    question: '오전 11시쯤 주문하면 내일 도착하는지 궁금합니다. 급하게 필요해서 확인 부탁드립니다.',
    answer:
      '안녕하세요, 멍득템 고객센터입니다. 평일 오후 2시 이전 주문 건은 당일 출고되며, 대부분 다음 영업일 수령 가능합니다. 다만 지역 택배사 물량에 따라 1일 정도 지연될 수 있습니다.',
  },
  {
    id: 5,
    category: '회원/포인트',
    title: '가입할 때 받은 3,000P는 어떻게 사용하나요?',
    author: '박*영',
    date: '2026. 12. 10',
    status: 'answered',
    question: '포인트가 3,000P 적립되어 있는데 주문할 때 바로 적용할 수 있나요?',
    answer:
      '네, 장바구니 또는 상품의 [주문] 버튼을 눌러 열리는 주문 창에서 사용하실 포인트를 입력하거나 [전액 사용] 버튼을 클릭하시면 1P = 10원 기준으로 즉시 할인됩니다.',
  },
  {
    id: 4,
    category: '주문/결제',
    title: '주문 취소는 어디서 하나요?',
    author: '이*훈',
    date: '2026. 12. 06',
    status: 'answered',
    question: '주문을 잘못 넣어서 취소하고 싶은데 경로를 못 찾겠습니다.',
    answer:
      '상단 헤더의 본인 이름(멤버십) 클릭 → [주문 내역] 탭에서 상태가 "주문 확정"인 주문의 [주문 취소] 버튼을 누르시면 바로 취소 처리됩니다. 출고(배송중) 이후에는 고객센터로 문의해 주세요.',
  },
  {
    id: 3,
    category: '교환/반품',
    title: '개봉하지 않은 제품 교환·반품 기준이 궁금합니다.',
    author: '최*지',
    date: '2026. 11. 29',
    status: 'answered',
    question: '사이즈를 잘못 주문했는데 미개봉 상태면 반품 가능한가요?',
    answer:
      '수령 후 7일 이내 미개봉·미훼손 상태라면 교환 및 반품이 가능합니다. 제품 하자 또는 오배송의 경우 배송비는 전액 당사가 부담하며, 단순 변심 시 왕복 배송비가 발생할 수 있습니다.',
  },
  {
    id: 2,
    category: '회원/포인트',
    title: '골드로그, VIP 등급 산정 기준을 알려주세요.',
    author: '정*민',
    date: '2026. 11. 21',
    status: 'answered',
    question: '누적 구매 금액이 얼마 이상이면 등급이 올라가나요?',
    answer:
      '누적 결제 금액 20만 원 이상 시 골드로그, 50만 원 이상 시 VIP 멤버로 자동 승급됩니다. 멤버십 혜택 메뉴에서 등급별 혜택을 상세히 확인하실 수 있습니다.',
  },
  {
    id: 1,
    category: '배송',
    title: '배송지 요청사항 변경은 어떻게 하나요?',
    author: '한*서',
    date: '2026. 11. 12',
    status: 'pending',
    question: '방금 주문했는데 공동현관 비밀번호를 빠뜨렸습니다. 추가 반영 가능할까요?',
  },
];

const QNA_STORAGE_KEY = 'mung-shop-support-qna';

function readInitialQna(): QnaItem[] {
  try {
    const raw = localStorage.getItem(QNA_STORAGE_KEY);
    if (!raw) return INITIAL_QNA;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as QnaItem[]) : INITIAL_QNA;
  } catch {
    return INITIAL_QNA;
  }
}

function maskName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '고*';
  if (trimmed.length === 1) return `${trimmed}*`;
  if (trimmed.length === 2) return `${trimmed[0]}*`;
  return `${trimmed[0]}*${trimmed[trimmed.length - 1]}`;
}

const BOARD_PAGE_SIZE = 5;

function BoardPagination({
  currentPage,
  totalItems,
  onPageChange,
}: {
  currentPage: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}) {
  if (totalItems <= BOARD_PAGE_SIZE) return null;
  const totalPages = Math.ceil(totalItems / BOARD_PAGE_SIZE);
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const pages = Array.from({ length: totalPages }, (_, index) => index + 1);

  return (
    <nav
      aria-label="게시판 페이지 이동"
      className="flex items-center justify-center gap-1.5 pt-4"
    >
      <button
        type="button"
        disabled={safePage === 1}
        onClick={() => onPageChange(safePage - 1)}
        className="px-3 h-9 border border-[#D9D2C7] bg-white text-xs font-medium text-[#57524C] hover:text-[#1C1B19] hover:border-[#1C1B19] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        이전
      </button>
      {pages.map((page) => {
        const active = page === safePage;
        return (
          <button
            key={page}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onPageChange(page)}
            className={`w-9 h-9 text-xs font-medium tabular-nums border transition-colors cursor-pointer ${
              active
                ? 'bg-[#1C1B19] text-white border-[#1C1B19]'
                : 'bg-white text-[#57524C] border-[#D9D2C7] hover:text-[#1C1B19] hover:border-[#1C1B19]'
            }`}
          >
            {page}
          </button>
        );
      })}
      <button
        type="button"
        disabled={safePage === totalPages}
        onClick={() => onPageChange(safePage + 1)}
        className="px-3 h-9 border border-[#D9D2C7] bg-white text-xs font-medium text-[#57524C] hover:text-[#1C1B19] hover:border-[#1C1B19] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        다음
      </button>
    </nav>
  );
}

export function SupportPage({ memberName }: { memberName?: string }) {
  const [activeTab, setActiveTab] = useState<'notice' | 'qna'>('notice');
  const [notices, setNotices] = useState<NoticeItem[]>(NOTICES);
  const [openNoticeId, setOpenNoticeId] = useState<number | null>(NOTICES[0].id);
  const [noticePage, setNoticePage] = useState(1);
  const [qnaItems, setQnaItems] = useState<QnaItem[]>(readInitialQna);
  const [openQnaId, setOpenQnaId] = useState<number | null>(INITIAL_QNA[0].id);
  const [qnaPage, setQnaPage] = useState(1);
  const [writing, setWriting] = useState(false);

  const [formCategory, setFormCategory] = useState<QnaItem['category']>('배송');
  const [formAuthor, setFormAuthor] = useState(memberName || '');
  const [formTitle, setFormTitle] = useState('');
  const [formQuestion, setFormQuestion] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      const [remoteNotices, remoteQna] = await Promise.all([
        fetchPublicNotices(),
        fetchPublicQna(),
      ]);
      if (!active) return;
      if (remoteNotices && remoteNotices.length > 0) {
        setNotices(remoteNotices);
        setOpenNoticeId(remoteNotices[0].id);
      }
      if (remoteQna && remoteQna.length > 0) {
        setQnaItems(
          remoteQna.map((item) => ({
            id: item.id,
            category: item.category,
            title: item.title,
            author: item.author,
            date: item.date,
            status: item.status,
            question: item.question,
            answer: item.answer || undefined,
          })),
        );
        setOpenQnaId(remoteQna[0].id);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const noticeTotalPages = Math.max(1, Math.ceil(notices.length / BOARD_PAGE_SIZE));
  const safeNoticePage = Math.min(Math.max(1, noticePage), noticeTotalPages);
  const visibleNotices = notices.slice(
    (safeNoticePage - 1) * BOARD_PAGE_SIZE,
    safeNoticePage * BOARD_PAGE_SIZE,
  );

  const qnaTotalPages = Math.max(1, Math.ceil(qnaItems.length / BOARD_PAGE_SIZE));
  const safeQnaPage = Math.min(Math.max(1, qnaPage), qnaTotalPages);
  const visibleQnaItems = qnaItems.slice(
    (safeQnaPage - 1) * BOARD_PAGE_SIZE,
    safeQnaPage * BOARD_PAGE_SIZE,
  );

  const handleSubmitQna = async (event: FormEvent) => {
    event.preventDefault();
    const title = formTitle.trim();
    const question = formQuestion.trim();
    const author = maskName(formAuthor || memberName || '방문자');

    if (title.length < 2 || question.length < 5) {
      setFormError('제목(2자 이상)과 문의 내용(5자 이상)을 입력해 주세요.');
      return;
    }

    try {
      const result = await submitPublicQna({
        category: formCategory,
        title,
        author,
        question,
      });

      if (result.schemaReady && result.item) {
        const created = result.item;
        const newItem: QnaItem = {
          id: created.id,
          category: created.category,
          title: created.title,
          author: created.author,
          date: created.date,
          status: created.status,
          question: created.question,
          answer: created.answer || undefined,
        };
        setQnaItems((prev) => [newItem, ...prev]);
        setQnaPage(1);
        setOpenQnaId(newItem.id);
        setFormTitle('');
        setFormQuestion('');
        setFormError('');
        setWriting(false);
        return;
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '문의 등록 중 오류가 발생했습니다.');
      return;
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}. ${String(now.getMonth() + 1).padStart(2, '0')}. ${String(now.getDate()).padStart(2, '0')}`;
    const nextId = qnaItems.reduce((max, item) => Math.max(max, item.id), 0) + 1;

    const newItem: QnaItem = {
      id: nextId,
      category: formCategory,
      title,
      author,
      date: dateStr,
      status: 'pending',
      question,
    };

    const nextList = [newItem, ...qnaItems];
    setQnaItems(nextList);
    try {
      localStorage.setItem(QNA_STORAGE_KEY, JSON.stringify(nextList));
    } catch {
      // ignore storage errors
    }

    setQnaPage(1);
    setOpenQnaId(newItem.id);
    setFormTitle('');
    setFormQuestion('');
    setFormError('');
    setWriting(false);
  };

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12 space-y-10">
      {/* Header */}
      <div className="border-b border-[#EAE4DB] pb-6 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div>
          <p className="text-xs tracking-[0.12em] uppercase text-[#756F67]">Customer Center</p>
          <h1
            className="text-3xl font-medium mt-1"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            고객센터
          </h1>
          <p className="text-sm text-[#57524C] mt-2">
            공지사항과 자주 묻는 질문, 1:1 문의를 확인하실 수 있습니다.
          </p>
        </div>

        <div className="grid sm:grid-cols-3 gap-4 lg:gap-6 text-xs bg-white border border-[#EAE4DB] px-5 py-4">
          <div className="flex items-start gap-2.5">
            <Phone className="w-4 h-4 text-[#9A4329] shrink-0 mt-0.5" />
            <div>
              <p className="text-[#756F67]">전화 상담</p>
              <p className="font-semibold text-[#1C1B19] mt-0.5 tabular-nums">070-4833-6890</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Mail className="w-4 h-4 text-[#9A4329] shrink-0 mt-0.5" />
            <div>
              <p className="text-[#756F67]">이메일 문의</p>
              <p className="font-semibold text-[#1C1B19] mt-0.5">support@mung-deuktem.co.kr</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-[#9A4329] shrink-0 mt-0.5" />
            <div>
              <p className="text-[#756F67]">운영 시간</p>
              <p className="font-semibold text-[#1C1B19] mt-0.5 tabular-nums">평일 09:00 – 18:00</p>
            </div>
          </div>
        </div>
      </div>

      {/* Board Tabs: 공지사항 | Q&A */}
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-[#EAE4DB]">
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setActiveTab('notice')}
              className={`py-3 px-4 sm:px-6 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'notice'
                  ? 'border-[#1C1B19] text-[#1C1B19]'
                  : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
              }`}
            >
              공지사항 ({notices.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('qna')}
              className={`py-3 px-4 sm:px-6 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'qna'
                  ? 'border-[#1C1B19] text-[#1C1B19]'
                  : 'border-transparent text-[#756F67] hover:text-[#1C1B19]'
              }`}
            >
              Q&amp;A ({qnaItems.length})
            </button>
          </div>

          {activeTab === 'qna' && (
            <button
              type="button"
              onClick={() => {
                setWriting((prev) => !prev);
                setFormError('');
              }}
              className="mb-1.5 px-3.5 py-2 bg-[#1C1B19] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#33312E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {writing ? '작성 닫기' : '질문 작성'}
            </button>
          )}
        </div>

        {/* 공지사항 게시판 */}
        {activeTab === 'notice' && (
          <div className="space-y-4">
          <div className="bg-white border border-[#EAE4DB]">
            <div className="hidden md:grid grid-cols-12 gap-3 px-6 py-3 border-b border-[#EAE4DB] bg-[#FAF9F6] text-xs font-medium text-[#756F67]">
              <span className="col-span-1 text-center">번호</span>
              <span className="col-span-1 text-center">분류</span>
              <span className="col-span-7">제목</span>
              <span className="col-span-2 text-center">작성일</span>
              <span className="col-span-1 text-center">조회</span>
            </div>

            <ul className="divide-y divide-[#EAE4DB]">
              {visibleNotices.map((notice) => {
                const isOpen = openNoticeId === notice.id;
                return (
                  <li key={notice.id}>
                    <button
                      type="button"
                      onClick={() => setOpenNoticeId(isOpen ? null : notice.id)}
                      className="w-full text-left px-4 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 items-center hover:bg-[#FAF9F6] transition-colors cursor-pointer"
                    >
                      <span className="hidden md:block md:col-span-1 text-center text-xs tabular-nums text-[#756F67]">
                        {notice.pinned ? (
                          <strong className="text-[#9A4329]">공지</strong>
                        ) : (
                          notice.id
                        )}
                      </span>
                      <span className="hidden md:block md:col-span-1 text-center text-xs text-[#57524C]">
                        {notice.category}
                      </span>
                      <div className="md:col-span-7 flex items-center justify-between md:justify-start gap-2 min-w-0">
                        <div className="min-w-0">
                          <span className="md:hidden text-[11px] font-medium text-[#9A4329] mr-2">
                            {notice.pinned ? '공지' : notice.category}
                          </span>
                          <span className="text-sm font-medium text-[#1C1B19]">
                            {notice.title}
                          </span>
                        </div>
                        <span className="md:hidden text-[#756F67] shrink-0">
                          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </span>
                      </div>
                      <span className="text-xs text-[#756F67] md:col-span-2 md:text-center tabular-nums">
                        {notice.date}
                      </span>
                      <span className="hidden md:flex md:col-span-1 items-center justify-center gap-1 text-xs text-[#756F67] tabular-nums">
                        {notice.views}
                        {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="px-5 sm:px-8 py-5 bg-[#FAF9F6] border-t border-[#F0ECE6] text-sm text-[#3F3B36] leading-relaxed">
                        <div className="md:pl-16 max-w-3xl whitespace-pre-line">{notice.content}</div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <BoardPagination
            currentPage={safeNoticePage}
            totalItems={notices.length}
            onPageChange={(page) => {
              setNoticePage(page);
              setOpenNoticeId(null);
            }}
          />
          </div>
        )}

        {/* Q&A 게시판 */}
        {activeTab === 'qna' && (
          <div className="space-y-6">
            {writing && (
              <form
                onSubmit={handleSubmitQna}
                className="bg-white border border-[#EAE4DB] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[#EAE4DB] pb-3">
                  <h2 className="text-base font-semibold text-[#1C1B19]">새 Q&amp;A 문의 작성</h2>
                  <span className="text-xs text-[#756F67]">작성한 글은 브라우저에 임시 저장됩니다.</span>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="qna-category" className="block text-xs font-medium text-[#57524C] mb-1.5">
                      분류
                    </label>
                    <select
                      id="qna-category"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value as QnaItem['category'])}
                      className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                    >
                      <option value="배송">배송</option>
                      <option value="주문/결제">주문/결제</option>
                      <option value="회원/포인트">회원/포인트</option>
                      <option value="교환/반품">교환/반품</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="qna-author" className="block text-xs font-medium text-[#57524C] mb-1.5">
                      작성자 (자동 마스킹 표시)
                    </label>
                    <input
                      id="qna-author"
                      type="text"
                      value={formAuthor}
                      onChange={(e) => setFormAuthor(e.target.value)}
                      placeholder="예: 홍길동"
                      maxLength={20}
                      className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="qna-title" className="block text-xs font-medium text-[#57524C] mb-1.5">
                    제목
                  </label>
                  <input
                    id="qna-title"
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="문의 제목을 입력해 주세요"
                    maxLength={80}
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="qna-question" className="block text-xs font-medium text-[#57524C] mb-1.5">
                    문의 내용
                  </label>
                  <textarea
                    id="qna-question"
                    rows={4}
                    value={formQuestion}
                    onChange={(e) => setFormQuestion(e.target.value)}
                    placeholder="궁금하신 내용을 자세히 입력해 주세요."
                    maxLength={600}
                    className="w-full px-3 py-2.5 border border-[#D9D2C7] text-sm bg-[#FAF9F6] focus:bg-white focus:border-[#1C1B19] outline-none resize-y"
                  />
                </div>

                {formError && <p className="text-xs text-[#9A4329]">{formError}</p>}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWriting(false);
                      setFormError('');
                    }}
                    className="px-4 py-2 border border-[#D4CCC0] text-xs font-medium text-[#57524C] hover:text-[#1C1B19] cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-[#9A4329] text-white text-xs font-medium hover:bg-[#823620] cursor-pointer"
                  >
                    문의 등록
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white border border-[#EAE4DB]">
              <div className="hidden md:grid grid-cols-12 gap-3 px-6 py-3 border-b border-[#EAE4DB] bg-[#FAF9F6] text-xs font-medium text-[#756F67]">
                <span className="col-span-1 text-center">번호</span>
                <span className="col-span-2 text-center">분류</span>
                <span className="col-span-5">제목</span>
                <span className="col-span-1 text-center">작성자</span>
                <span className="col-span-2 text-center">작성일</span>
                <span className="col-span-1 text-center">상태</span>
              </div>

              <ul className="divide-y divide-[#EAE4DB]">
                {visibleQnaItems.map((item) => {
                  const isOpen = openQnaId === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setOpenQnaId(isOpen ? null : item.id)}
                        className="w-full text-left px-4 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 items-center hover:bg-[#FAF9F6] transition-colors cursor-pointer"
                      >
                        <span className="hidden md:block md:col-span-1 text-center text-xs tabular-nums text-[#756F67]">
                          {item.id}
                        </span>
                        <span className="hidden md:block md:col-span-2 text-center text-xs text-[#57524C]">
                          {item.category}
                        </span>
                        <div className="md:col-span-5 flex items-center justify-between md:justify-start gap-2 min-w-0">
                          <div className="min-w-0">
                            <span className="md:hidden text-[11px] font-medium text-[#756F67] mr-2">
                              {item.category}
                            </span>
                            <span className="text-sm font-medium text-[#1C1B19]">
                              {item.title}
                            </span>
                          </div>
                          <span className="md:hidden text-[#756F67] shrink-0">
                            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                        </div>
                        <span className="hidden md:block md:col-span-1 text-center text-xs text-[#57524C]">
                          {item.author}
                        </span>
                        <div className="flex items-center justify-between md:justify-center md:col-span-2 text-xs text-[#756F67] tabular-nums">
                          <span>
                            <span className="md:hidden mr-2 text-[#57524C]">{item.author}</span>
                            {item.date}
                          </span>
                          <span
                            className={`md:hidden font-medium ${
                              item.status === 'answered' ? 'text-[#2F4B26]' : 'text-[#9A4329]'
                            }`}
                          >
                            {item.status === 'answered' ? '답변 완료' : '답변 대기'}
                          </span>
                        </div>
                        <span
                          className={`hidden md:flex md:col-span-1 items-center justify-center gap-1 text-xs font-medium whitespace-nowrap ${
                            item.status === 'answered' ? 'text-[#2F4B26]' : 'text-[#9A4329]'
                          }`}
                        >
                          {item.status === 'answered' ? '완료' : '대기'}
                          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="px-5 sm:px-8 py-5 bg-[#FAF9F6] border-t border-[#F0ECE6] space-y-4">
                          <div className="md:pl-12 space-y-1.5">
                            <p className="text-xs font-semibold text-[#1C1B19]">Q. 문의 내용</p>
                            <p className="text-sm text-[#3F3B36] leading-relaxed whitespace-pre-line max-w-3xl">
                              {item.question}
                            </p>
                          </div>

                          <div className="md:pl-12 pt-3 border-t border-[#E5DFD5] space-y-1.5">
                            <p className="text-xs font-semibold text-[#9A4329]">A. 멍득템 고객센터 답변</p>
                            {item.answer ? (
                              <p className="text-sm text-[#3F3B36] leading-relaxed whitespace-pre-line max-w-3xl">
                                {item.answer}
                              </p>
                            ) : (
                              <p className="text-sm text-[#756F67]">
                                담당자가 확인 중입니다. 평일 기준 24시간 이내에 답변드리겠습니다.
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            <BoardPagination
              currentPage={safeQnaPage}
              totalItems={qnaItems.length}
              onPageChange={(page) => {
                setQnaPage(page);
                setOpenQnaId(null);
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
