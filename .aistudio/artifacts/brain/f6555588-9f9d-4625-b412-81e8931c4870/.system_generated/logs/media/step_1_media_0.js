import { useMemo, useState } from 'react'
import './App.css'

const BenefitModal = ({ open, onClose, onOpenPoints }) => {
  if (!open) return null
  return (
    <div className="benefit-modal" role="dialog" aria-modal="true" aria-labelledby="benefit-modal-title">
      <button className="benefit-modal__backdrop" onClick={onClose} aria-label="혜택 팝업 닫기" />
      <div className="benefit-modal__panel">
        <div className="benefit-modal__header">
          <div><strong>멍득템 회원 등급 &amp; 혜택</strong><p>가입 후 첫 결제 시 구매금액의 5% 적립</p></div>
          <button onClick={onClose} aria-label="닫기">×</button>
        </div>
        <div className="benefit-modal__body">
          <div className="benefit-modal__welcome">
            <div><small>NEW MEMBER WELCOME</small><h2 id="benefit-modal-title">첫 결제 구매금액 5% 적립</h2><p>장바구니 할인도 상품 금액 자동 적용</p></div>
            <button>쿠폰 받기</button>
          </div>
          <div className="benefit-modal__section-title">멍득템 멤버 등급 체계</div>
          <div className="benefit-modal__tiers">
            <div><b>♥ 포치 클럽 (신규 가입 고객)</b><p>신규 가입 시 3,000P 적립 + 첫 결제 3,000P 적립<br/>포토 리뷰 작성 시 500P 무제한 적립</p></div>
            <div><b>♛ 골드로그 (누적 20만원 이상)</b><p>매월 무료배송 쿠폰 2매 + 비회원 대상 선착순 적립 진행</p></div>
            <div><b>♛ VIP 멤버 (누적 50만원 이상)</b><p>상시 6% 할인 + 우선 배송 + VIP 전용 신제품 사전 체험</p></div>
          </div>
        </div>
        <div className="benefit-modal__actions">
          <button onClick={onOpenPoints}>내 적립금 현황 확인</button>
          <button onClick={onClose}>확인 완료</button>
        </div>
      </div>
    </div>
  )
}

const PointsModal = ({ open, onClose, onLogout, points = 0, history = [] }) => {
  if (!open) return null
  return (
    <div className="points-modal" role="dialog" aria-modal="true" aria-labelledby="points-modal-title">
      <button className="points-modal__backdrop" onClick={onClose} aria-label="포인트 팝업 닫기" />
      <div className="points-modal__panel">
        <div className="points-modal__header">
          <div><b>💰 내 포인트 적립금</b><p>1P = 10원으로 결제 시 사용할 수 있습니다</p></div>
          <button onClick={onClose} aria-label="닫기">×</button>
        </div>
        <div className="points-modal__body">
          <div className="points-modal__available">
            <small>AVAILABLE POINTS</small>
            <h2 id="points-modal-title">{points.toLocaleString()} <span>P</span></h2>
            <p>사용 가능한 적립금 적립일로부터 1년</p>
          </div>
          <div className="points-modal__box">
            <h3>✣ 포인트 적립 혜택 요약</h3>
            <div><span>사진 상품 후기 작성</span><b>+500P / 건</b></div>
            <div><span>일반 텍스트 후기 작성</span><b>+300P / 건</b></div>
            <div><span>신규 회원 가입 적립</span><b>+3,000P</b></div>
            <div><span>구매 금액 기반 적립</span><b>결제액의 1%</b></div>
          </div>
          <div className="points-modal__box">
            <h3>◷ 최근 적립 및 사용 내역</h3>
            {history.length ? history.map((item, index) => (
              <div key={`${item.label}-${index}`}><span>{item.label}</span><b>{item.date}</b><em>{item.amount > 0 ? '+' : ''}{item.amount.toLocaleString()}P</em></div>
            )) : <div><span>적립 내역이 없습니다.</span></div>}
          </div>
        </div>
        <button className="points-modal__action" onClick={onClose}>추가 쓰고 500P 더 받기 <span>→</span></button>
        {onLogout && <button className="points-modal__logout" onClick={onLogout}>로그아웃</button>}
      </div>
    </div>
  )
}

const WON_PER_POINT = 10

const CartPointsControls = ({ currentUser, cartTotal, pointsToUse, setPointsToUse }) => {
  const availablePoints = currentUser?.points ?? 0
  const maxUsablePoints = Math.min(availablePoints, Math.floor(cartTotal / WON_PER_POINT))
  const usedPoints = Math.min(Math.max(0, Number(pointsToUse) || 0), maxUsablePoints)
  const discountedTotal = Math.max(0, cartTotal - usedPoints * WON_PER_POINT)

  return (
    <div className="cart-point-use">
      <div className="cart-point-use__head">
        <span>포인트 사용</span>
        <b>{availablePoints.toLocaleString()}P 보유</b>
      </div>
      <div className="cart-point-use__input">
        <input
          type="number"
          min="0"
          max={maxUsablePoints}
          value={usedPoints}
          disabled={!currentUser || maxUsablePoints === 0}
          onChange={(event) => setPointsToUse(Math.min(Math.max(0, Number(event.target.value) || 0), maxUsablePoints))}
          aria-label="사용 포인트"
        />
        <span>P</span>
        <button type="button" onClick={() => setPointsToUse(maxUsablePoints)} disabled={!currentUser || maxUsablePoints === 0}>전액 사용</button>
      </div>
      <div className="cart-point-use__total">
        <span>{usedPoints * WON_PER_POINT}원 차감</span>
        <strong>결제 예정 {discountedTotal.toLocaleString()}원</strong>
      </div>
    </div>
  )
}

const categories = [
  { name: '사료', sub: '건식·습식·자연식', image: 'https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=700&q=85' },
  { name: '간식', sub: '트릿·덴탈·수제', image: 'https://images.unsplash.com/photo-1601758228041-f3b2795255f1?auto=format&fit=crop&w=700&q=85' },
]

const products = [
  { id: 1, category: '사료', name: '데일리 그레인 프리 사료', option: '연어·고구마 2kg', price: 29000, oldPrice: 34000, rating: 4.8, reviews: 214, badge: 'BEST', image: 'https://images.unsplash.com/photo-1568640347023-a616a30bc3bd?auto=format&fit=crop&w=900&q=85' },
  { id: 2, category: '간식', name: '오늘의 부드러운 덴탈 트릿', option: '닭가슴살 120g', price: 8900, oldPrice: 12800, rating: 4.9, reviews: 328, badge: '22% SALE', image: 'https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=900&q=85' },
]

const Icon = ({ name, size = 20 }) => {
  const paths = {
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    bag: <><path d="M6 8h12l1 13H5L6 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
    heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5"/>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    address: <path d="M4 7h16M4 12h16M4 17h16"/>,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

const AuthPage = ({ mode }) => {
  const isSignup = mode === 'signup'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

  const hashPassword = async (value) => {
    const bytes = new TextEncoder().encode(value)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
  }

  const submitAuth = async (event) => {
    event.preventDefault()
    setMessage('')
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail || !password) {
      setMessage('이메일과 비밀번호를 입력해 주세요.')
      return
    }
    if (isSignup && name.trim().length < 2) {
      setMessage('이름을 2자 이상 입력해 주세요.')
      return
    }
    if (password.length < 6) {
      setMessage('비밀번호는 6자 이상이어야 합니다.')
      return
    }

    const users = JSON.parse(localStorage.getItem('mung-shop-users') || '[]')
    const passwordHash = await hashPassword(password)

    if (isSignup) {
      if (users.some((user) => user.email === normalizedEmail)) {
        setMessage('이미 가입된 이메일입니다.')
        return
      }
      const signupPoints = 3000
      users.push({
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        points: signupPoints,
        pointsHistory: [{ label: '신규 회원 가입 포인트 적립', date: new Date().toLocaleDateString('sv-SE'), amount: signupPoints }]
      })
      localStorage.setItem('mung-shop-users', JSON.stringify(users))
      localStorage.setItem('mung-shop-current-user', JSON.stringify({ name: name.trim(), email: normalizedEmail, points: signupPoints, pointsHistory: users[users.length - 1].pointsHistory }))
      setMessage('회원가입이 완료되었습니다.')
      return
    }

    const user = users.find((item) => item.email === normalizedEmail && item.passwordHash === passwordHash)
    if (!user) {
      setMessage('이메일 또는 비밀번호가 올바르지 않습니다.')
      return
    }
    localStorage.setItem('mung-shop-current-user', JSON.stringify({ name: user.name, email: user.email, points: user.points ?? 0, pointsHistory: user.pointsHistory ?? [] }))
    setMessage(`${user.name}님, 로그인이 완료되었습니다.`)
    window.location.href = '/'
  }

  return (
    <main className="auth-page">
      <a className="auth-page__back" href="/" aria-label="이전 페이지로">←</a>
      <section className="auth-page__content">
        <h1>{isSignup ? '회원가입' : '로그인'}</h1>
        <h2>{isSignup ? '지금 가입하면 5천원 즉시 할인!' : '지금 가입하면 5천원 즉시 할인!'}</h2>
        <p>{isSignup ? '멍특템샵과 함께 반려동물의 좋은 시간을 시작해요.' : '우리 멍멍이 맘마쇼핑 시작해볼까요?'}</p>

        <div className="auth-page__welcome">
          <div className="auth-page__cat">🐱</div>
          <div><small>회원가입 즉시 할인</small><strong>5,000<em>원</em></strong></div>
          <span>쿠폰 받기</span>
        </div>
        <div className="auth-page__bubble">5초만에 빠른 회원가입</div>

        <button className="auth-social auth-social--kakao"><b>●</b> 카카오톡으로 시작하기</button>
        <button className="auth-social auth-social--naver"><b>N</b> 네이버로 계속하기</button>
        <button className="auth-social auth-social--apple"><b>●</b> Apple로 계속하기</button>

        <div className="auth-page__tabs">
          <a className={!isSignup ? 'active' : ''} href="/login">이메일로 로그인</a>
          <a className={isSignup ? 'active' : ''} href="/signup">이메일로 회원가입</a>
        </div>
        <a className="auth-page__help" href="/login">로그인에 문제가 있으신가요?</a>
        <form className="auth-page__form" onSubmit={submitAuth}>
          {isSignup && <input value={name} onChange={(event) => setName(event.target.value)} placeholder="이름" aria-label="이름" />}
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="이메일" aria-label="이메일" />
          <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="비밀번호" aria-label="비밀번호" />
          {message && <p className="auth-page__message" role="status">{message}</p>}
          <button type="submit">{isSignup ? '회원가입' : '로그인'}</button>
        </form>
        <a className="auth-page__later" href="/">나중에 가입할래요</a>
      </section>
    </main>
  )
}

function App() {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('mung-shop-current-user') || 'null')
    } catch {
      return null
    }
  })
  const [cartItems, setCartItems] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('shop-cart') || '[]')
    } catch {
      return []
    }
  })
  const [cartOpen, setCartOpen] = useState(false)
  const [filter, setFilter] = useState('전체')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [liked, setLiked] = useState([])
  const [benefitOpen, setBenefitOpen] = useState(false)
  const [pointsOpen, setPointsOpen] = useState(false)
  const [shippingOpen, setShippingOpen] = useState(false)
  const [orderCompleted, setOrderCompleted] = useState(false)
  const [pointsToUse, setPointsToUse] = useState(0)
  const [orderStatus, setOrderStatus] = useState('')
  const [shippingForm, setShippingForm] = useState({
    recipientName: '',
    phone: '',
    postcode: '',
    address: '',
    addressDetail: '',
    request: ''
  })
  const visibleProducts = useMemo(() => {
    return products.filter((product) => {
      const categoryMatch = filter === '전체' || product.category === filter
      const searchMatch = !query || `${product.name} ${product.category}`.toLowerCase().includes(query.toLowerCase())
      return categoryMatch && searchMatch
    })
  }, [filter, query])

  const bestProducts =useMemo(() => {
    return products.filter((product) => product.badge)
  }, [])

  const toggleLike = (id) => setLiked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  const addToCart = (product) => setCartItems((items) => {
    const existing = items.find((item) => item.id === product.id)
    const nextItems = existing
      ? items.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
      : [...items, { ...product, quantity: 1 }]
    sessionStorage.setItem('shop-cart', JSON.stringify(nextItems))
    return nextItems
  })
  const cartCount = cartItems.reduce((total, item) => total + item.quantity, 0)
  const cartTotal = cartItems.reduce((total, item) => total + item.price * item.quantity, 0)
  const changeCartQuantity = (id, delta) => {
    setCartItems((items) => {
      const nextItems = items.map((item) => item.id === id ? { ...item, quantity: Math.max(1, item.quantity + delta) } : item)
      sessionStorage.setItem('shop-cart', JSON.stringify(nextItems))
      return nextItems
    })
  }
  const completeOrder = () => {
    if (!shippingForm.recipientName.trim() || !shippingForm.phone.trim() || !shippingForm.postcode.trim() || !shippingForm.address.trim()) {
      setOrderStatus('필수 배송 정보를 입력해 주세요.')
      return
    }
    const availablePoints = currentUser?.points ?? 0
    const maxUsablePoints = Math.min(availablePoints, Math.floor(cartTotal / WON_PER_POINT))
    const usedPoints = Math.min(Math.max(0, pointsToUse), maxUsablePoints)

    if (currentUser && usedPoints > 0) {
      const nextPoints = availablePoints - usedPoints
      const nextHistory = [
        ...(currentUser.pointsHistory ?? []),
        { label: '장바구니 포인트 사용', date: new Date().toLocaleDateString('sv-SE'), amount: -usedPoints }
      ]
      const nextUser = { ...currentUser, points: nextPoints, pointsHistory: nextHistory }
      setCurrentUser(nextUser)
      localStorage.setItem('mung-shop-current-user', JSON.stringify(nextUser))

      const users = JSON.parse(localStorage.getItem('mung-shop-users') || '[]')
      const nextUsers = users.map((user) => user.email === currentUser.email
        ? { ...user, points: nextPoints, pointsHistory: nextHistory }
        : user)
      localStorage.setItem('mung-shop-users', JSON.stringify(nextUsers))
    }

    setPointsToUse(0)
    setCartItems([])
    sessionStorage.removeItem('shop-cart')
    setCartOpen(false)
    setCheckoutOpen(false)
    setOrderStatus('주문완료')
  }
  const logout = () => {
    localStorage.removeItem('mung-shop-current-user')
    sessionStorage.removeItem('shop-cart')
    setCartItems([])
    setCartOpen(false)
    setCurrentUser(null)
    setPointsOpen(false)
    window.location.href = '/'
  }
  const scrollToSection = (event, id) => {
    event.preventDefault()
    setMenuOpen(false)
    if (id === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (window.location.pathname === '/login' || window.location.pathname === '/signup') {
    return <AuthPage mode={window.location.pathname === '/signup' ? 'signup' : 'login'} />
  }

  const productMatch = window.location.pathname.match(/^\/product\/(\d+)$/)
  if (productMatch) {
    const product = products.find((item) => item.id === Number(productMatch[1]))
    if (product) {
      return (
        <div className="app product-page" id="top">
          <div className="notice">
            <span>첫 주문 구매금액의 5% 적립</span>
            <b>WELCOME Mung-shop</b>
            <button className="notice-link" onClick={() => setBenefitOpen(true)}>혜택 보기</button>
          </div>
          <header className="header">
            <a className="brand" href="/" aria-label="멍특템샵 홈"><img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" /></a>
            <nav className={menuOpen ? 'nav open' : 'nav'}>
              <a href="/" onClick={() => setMenuOpen(false)}>Home</a>
              <a href="/shop" onClick={() => setMenuOpen(false)}>shop</a>
              <a href="/benefit" onClick={() => setMenuOpen(false)}>특가헤택</a>
              <a href="/guide" onClick={() => setMenuOpen(false)}>가이드</a>
              <a href="/#customer-center" onClick={() => setMenuOpen(false)}>고객센터</a>
            </nav>
            <div className="header-actions">
              <button className="icon-button" onClick={() => setSearchOpen(true)} aria-label="검색 열기"><Icon name="search" /></button>
              {!currentUser && <><a className="header-auth" href="/signup">회원가입</a><a className="header-auth" href="/login">로그인</a></>}
              {currentUser ? (
                <button className="header-user" onClick={() => setPointsOpen(true)}><Icon name="user" /><b>{currentUser.name}</b></button>
              ) : (
                <button className="icon-button desktop-only" aria-label="회원 정보"><Icon name="user" /></button>
              )}
              <button className="icon-button cart" onClick={() => setCartOpen(true)} aria-label={`장바구니 ${cartCount}개`}><Icon name="bag" /><span>{cartCount}</span></button>
              <button className="icon-button" onClick={() => setShippingOpen(true)} aria-label="배송정보"><Icon name="address" /></button>
              <button className="icon-button menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="메뉴 열기"><Icon name="menu" /></button>
            </div>
          </header>

          <main className="product-detail">
            <a className="product-detail__back" href="/shop">← 카테고리로 돌아가기</a>
            <div className="product-detail__grid">
              <div className="product-detail__image"><img src={product.image} alt={product.name} /><span>{product.badge}</span></div>
              <div className="product-detail__info">
                <p>{product.category} · {product.option}</p>
                <h1>{product.name}</h1>
                <div className="rating">★ {product.rating} <span>리뷰 {product.reviews}</span></div>
                <div className="product-detail__price"><strong>{product.price.toLocaleString()}원</strong>{product.oldPrice && <del>{product.oldPrice.toLocaleString()}원</del>}</div>
                <p className="product-detail__description">매일의 일상에 어울리는 엄선된 제품입니다. 상세 옵션과 사용 목적을 확인한 뒤 장바구니에 담아 주세요.</p>
                <button className="product-detail__add" onClick={() => { addToCart(product); setCartOpen(true) }}>장바구니 담기</button>
              </div>
            </div>
          </main>

          <footer className="site-footer" id="customer-center">
            <div className="footer-top">
              <a className="brand footer-brand" href="/"><img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" /></a>
              <div className="footer-info">
                <p>상호: 멍 득템 | 대표자명: 정동일</p>
                <p>사업자등록번호:123-45-67890 | 통신판매업신고번호: 제 1234-경기-5678 호</p>
                <p>개인정보책임관리자: 정동일 | 경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019</p>
                <p>support@mung-deuktem.co.kr | 070-4833-6890</p>
              </div>
              <nav className="footer-links" aria-label="푸터 메뉴"><a href="#top">교환/환불 정책</a><a href="#top">이용약관</a><a href="#top">개인정보처리방침</a></nav>
            </div>
            <div className="footer-copyright">Copyright © 2026 mung-deuktem.shop All rights reserved</div>
          </footer>
          {searchOpen && (
            <div className="search-overlay" role="dialog" aria-modal="true" aria-label="상품 검색">
              <button className="close" onClick={() => setSearchOpen(false)} aria-label="닫기"><Icon name="close" /></button>
              <div><p>WHAT ARE YOU LOOKING FOR?</p><div className="search-field"><Icon name="search" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="상품명 또는 카테고리 검색" /></div><a className="button dark" href="/#products" onClick={() => setSearchOpen(false)}>검색 결과 보기</a></div>
            </div>
          )}
          {cartOpen && (
            <div className="cart-overlay" role="dialog" aria-modal="true" aria-label="장바구니">
              <button className="cart-backdrop" onClick={() => setCartOpen(false)} aria-label="장바구니 닫기" />
              <aside className="cart-panel">
                <div className="cart-panel__header"><h2>장바구니 <span>{cartCount}</span></h2><button onClick={() => setCartOpen(false)} aria-label="닫기"><Icon name="close" /></button></div>
                {cartItems.length === 0 ? <div className="cart-empty">담은 상품이 없습니다.</div> : <>
                  <div className="cart-list">
                    {cartItems.map((item) => (
                      <div className="cart-item" key={item.id}>
                        <img src={item.image} alt={item.name} />
                        <div>
                          <h3>{item.name}</h3>
                          <p>{item.option}</p>
                          <strong>{item.price.toLocaleString()}원</strong>
                          <div className="cart-item__counter">
                            <button onClick={() => changeCartQuantity(item.id, -1)} aria-label="수량 감소">−</button>
                            <b>{item.quantity}</b>
                            <button onClick={() => changeCartQuantity(item.id, 1)} aria-label="수량 증가">+</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cart-panel__footer">
                    <div><span>합계</span><strong>{cartTotal.toLocaleString()}원</strong></div>
                    <CartPointsControls currentUser={currentUser} cartTotal={cartTotal} pointsToUse={pointsToUse} setPointsToUse={setPointsToUse} />
                    <a className="cart-panel__more" href="/shop" onClick={() => setCartOpen(false)}>다른 상품 담기</a>
                    <div className="cart-panel__actions">
                      <button className="cart-panel__add" onClick={() => setCartOpen(false)}>장바구니 담기</button>
                      <button className="cart-panel__order" onClick={() => { setCartOpen(false); setShippingOpen(true) }}>주문하기</button>
                    </div>
                  </div>
                </>}
              </aside>
            </div>
          )}

          <BenefitModal open={benefitOpen} onClose={() => setBenefitOpen(false)} onOpenPoints={() => { setBenefitOpen(false); setPointsOpen(true) }} />
          <PointsModal open={pointsOpen} onClose={() => setPointsOpen(false)} onLogout={logout} points={currentUser?.points ?? 0} history={currentUser?.pointsHistory ?? []} />
          {shippingOpen && (
            <div className="shipping-overlay" role="dialog" aria-modal="true" aria-label="배송정보 입력">
              <div className="shipping-panel" style={{ maxWidth: '480px', margin: '0 auto' }}>
                <button className="close" onClick={() => { setShippingOpen(false); setOrderCompleted(false) }} aria-label="닫기">
                  <Icon name="close" />
                </button>
                {orderCompleted ? (
                  <>
                    <h2>주문완료</h2>
                    <div style={{ textAlign: 'center', marginTop: '30px' }}>
                      <p style={{ fontSize: '14px', marginBottom: '24px' }}>주문이 정상적으로 완료되었습니다.</p>
                      <button
                        onClick={() => {
                          setPointsToUse(0)
                          setCartItems([])
                          sessionStorage.removeItem('shop-cart')
                          setShippingOpen(false)
                          setOrderCompleted(false)
                          setOrderStatus('')
                        }}
                        style={{
                          height: '44px',
                          border: '1px solid #a94d31',
                          borderRadius: '999px',
                          background: 'white',
                          color: '#a94d31',
                          cursor: 'pointer',
                          fontSize: '11px',
                        }}
                      >
                        쇼핑 계속하기
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <h2>배송 정보 입력</h2>
                    <form
                      style={{
                        display: 'grid',
                        gap: '16px',
                        marginBottom: '24px',
                      }}
                      onSubmit={e => {
                        e.preventDefault()
                        const formData = new FormData(e.target)
                        setShippingForm({
                          recipientName: formData.get('recipientName') || '',
                          phone: formData.get('phone') || '',
                          postcode: formData.get('postcode') || '',
                          address: formData.get('address') || '',
                          addressDetail: formData.get('addressDetail') || '',
                          request: formData.get('request') || '',
                        })
                        setOrderCompleted(true)
                      }}
                    >
                      <div style={{ display: 'grid', gap: '12px' }}>
                        <div>
                          <label>수령인 이름 <span style={{ color: '#a94d31' }}>*</span></label>
                          <input
                            type="text"
                            value={shippingForm.recipientName}
                            onChange={(e) =>
                              setShippingForm({ ...shippingForm, recipientName: e.target.value })
                            }
                            required
                            placeholder="받는 분 성함"
                          />
                        </div>
                        <div>
                          <label>연락처 <span style={{ color: '#a94d31' }}>*</span></label>
                          <input
                            type="tel"
                            value={shippingForm.phone}
                            onChange={(e) =>
                              setShippingForm({ ...shippingForm, phone: e.target.value })
                            }
                            required
                            placeholder="010-1234-5678"
                          />
                        </div>
                        <div>
                          <label>우편번호</label>
                          <input
                            type="text"
                            value={shippingForm.postcode}
                            onChange={(e) =>
                              setShippingForm({ ...shippingForm, postcode: e.target.value })
                            }
                            placeholder="예: 12345"
                          />
                          <button
                            style={{
                              marginLeft: '8px',
                              height: '32px',
                              border: '1px solid #ddd',
                              borderRadius: '6px',
                              cursor: 'pointer',
                            }}
                            onClick={() => window.open('/', '_blank')}
                          >
                            주소찾기
                          </button>
                        </div>
                        <div>
                          <label>주소</label>
                          <input
                            type="text"
                            value={shippingForm.address}
                            onChange={(e) =>
                              setShippingForm({ ...shippingForm, address: e.target.value })
                            }
                            placeholder="도로명 주소"
                            required
                          />
                          <input
                            type="text"
                            value={shippingForm.addressDetail}
                            onChange={(e) =>
                              setShippingForm({ ...shippingForm, addressDetail: e.target.value })
                            }
                            placeholder="상세 주소(동호실 등)"
                          />
                        </div>
                        <div>
                          <label>배송 요청사항</label>
                          <input
                            type="text"
                            value={shippingForm.request || ''}
                            onChange={(e) =>
                              setShippingForm({ ...shippingForm, request: e.target.value })
                            }
                            placeholder="예: 문 앞에 놓아주세요, 경비실에 맡겨주세요"
                          />
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          type="button"
                          style={{
                            height: '44px',
                            border: '1px solid #a94d31',
                            borderRadius: '999px',
                            background: 'white',
                            color: '#a94d31',
                            cursor: 'pointer',
                            fontSize: '11px',
                          }}
                          onClick={() => {
                            setPointsToUse(0)
                            setCartItems([])
                            sessionStorage.removeItem('shop-cart')
                            window.location.href = '/'
                          }}
                        >
                          취소
                        </button>
                        <button
                          type="submit"
                          style={{
                            height: '44px',
                            border: '1px solid #a94d31',
                            borderRadius: '999px',
                            background: '#a94d31',
                            color: 'white',
                            cursor: 'pointer',
                            fontSize: '11px',
                          }}
                        >
                          주문확인
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )
    }
  }

  if (window.location.pathname === '/benefit') {
    return (
      <div className="app shop-page" id="top">
        <div className="notice">
          <span>첫 주문 구매금액의 5% 적립</span>
          <b>WELCOME Mung-shop</b>
          <button className="notice-link" onClick={() => setBenefitOpen(true)}>혜택 보기</button>
        </div>

        <header className="header">
          <a className="brand" href="/" aria-label="멍특템샵 홈">
            <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
          </a>
          <nav className={menuOpen ? 'nav open' : 'nav'}>
            <a href="/" onClick={() => setMenuOpen(false)}>Home</a>
            <a href="/shop" onClick={() => setMenuOpen(false)}>shop</a>
            <a href="/benefit" onClick={() => setMenuOpen(false)}>특가헤택</a>
            <a href="/guide" onClick={() => setMenuOpen(false)}>가이드</a>
            <a href="/#customer-center" onClick={() => setMenuOpen(false)}>고객센터</a>
          </nav>
          <div className="header-actions">
            <button className="icon-button" onClick={() => setSearchOpen(true)} aria-label="검색 열기"><Icon name="search" /></button>
            {!currentUser && <><a className="header-auth" href="/signup">회원가입</a><a className="header-auth" href="/login">로그인</a></>}
            {currentUser ? (
              <button className="header-user" onClick={() => setPointsOpen(true)}><Icon name="user" /><b>{currentUser.name}</b></button>
            ) : (
              <button className="icon-button desktop-only" aria-label="회원 정보"><Icon name="user" /></button>
            )}
            <button className="icon-button cart" onClick={() => setCartOpen(true)} aria-label={`장바구니 ${cartCount}개`}><Icon name="bag" /><span>{cartCount}</span></button>
            <button className="icon-button menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="메뉴 열기"><Icon name="menu" /></button>
          </div>
        </header>

        <main className="shop-page-main">
          <section className="benefit" id="benefit">
            <div className="benefit-title">
              <p>MEMBER BENEFIT</p>
              <h2>모리포유와 시작하는 좋은 습관</h2>
            </div>
            <div className="benefit-grid">
              <article><b>01</b><h3>신규 가입 10% 할인</h3><p>첫 주문 시 즉시 적용되는 웰컴 쿠폰</p></article>
              <article><b>02</b><h3>리뷰 포인트 적립</h3><p>포토 리뷰 작성 시 500 포인트 지급</p></article>
              <article><b>03</b><h3>오늘 출발</h3><p>오후 2시 전 주문 시 당일 발송</p></article>
            </div>
          </section>

          <section className="section products" id="products">
            <div className="section-heading">
              <div><p>CURATED FOR EVERYDAY</p><h2>멍 득템 추천 제품</h2></div>
            </div>
            <div className="product-grid">
              {bestProducts.map((product) => (
                <article
                  className="product-card"
                  key={product.id}
                  role="link"
                  tabIndex={0}
                  onClick={() => { window.location.href = `/product/${product.id}` }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      window.location.href = `/product/${product.id}`
                    }
                  }}
                >
                  <div className="product-image">
                    <img src={product.image} alt={product.name} />
                    <span className="badge">{product.badge}</span>
                    <button className={liked.includes(product.id) ? 'heart liked' : 'heart'} onClick={(event) => { event.stopPropagation(); toggleLike(product.id) }} aria-label="찜하기"><Icon name="heart" /></button>
                    <button className="quick-add" onClick={(event) => { event.stopPropagation(); addToCart(product) }}>장바구니 담기</button>
                  </div>
                  <div className="product-info">
                    <p>{product.category} <span>· {product.option}</span></p>
                    <h3>{product.name}</h3>
                    <div className="rating">★ {product.rating} <span>리뷰 {product.reviews}</span></div>
                    <div className="price"><strong>{product.price.toLocaleString()}원</strong>{product.oldPrice && <del>{product.oldPrice.toLocaleString()}원</del>}</div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </main>

        <footer className="site-footer" id="customer-center">
          <div className="footer-top">
            <a className="brand footer-brand" href="/">
              <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
            </a>
            <div className="footer-info">
              <p>상호: 멍 득템 | 대표자명: 정동일</p>
              <p>사업자등록번호:123-45-67890 | 통신판매업신고번호: 제 1234-경기-5678 호</p>
              <p>개인정보책임관리자: 정동일 | 경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019</p>
              <p>support@mung-deuktem.co.kr | 070-4833-6890</p>
            </div>
            <nav className="footer-links" aria-label="푸터 메뉴">
              <a href="/">교환/환불 정책</a>
              <a href="/">이용약관</a>
              <a href="/">개인정보처리방침</a>
            </nav>
          </div>
          <div className="footer-copyright">Copyright © 2026 mung-deuktem.shop All rights reserved</div>
        </footer>

        {searchOpen && (
          <div className="search-overlay" role="dialog" aria-modal="true" aria-label="상품 검색">
            <button className="close" onClick={() => setSearchOpen(false)} aria-label="닫기"><Icon name="close" /></button>
            <div>
              <p>WHAT ARE YOU LOOKING FOR?</p>
              <div className="search-field"><Icon name="search" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="상품명 또는 카테고리 검색" /></div>
              <button className="button dark" onClick={() => { setSearchOpen(false); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }) }}>검색 결과 보기</button>
            </div>
          </div>
        )}

        {cartOpen && (
          <div className="cart-overlay" role="dialog" aria-modal="true" aria-label="장바구니">
            <button className="cart-backdrop" onClick={() => setCartOpen(false)} aria-label="장바구니 닫기" />
            <aside className="cart-panel">
              <div className="cart-panel__header">
                <h2>장바구니 <span>{cartCount}</span></h2>
                <button onClick={() => setCartOpen(false)} aria-label="닫기"><Icon name="close" /></button>
              </div>
              {cartItems.length === 0 ? (
                <div className="cart-empty">담은 상품이 없습니다.</div>
              ) : (
                <>
                  <div className="cart-list">
                    {cartItems.map((item) => (
                      <div className="cart-item" key={item.id}>
                        <img src={item.image} alt={item.name} />
                        <div>
                          <h3>{item.name}</h3><p>{item.option}</p><strong>{item.price.toLocaleString()}원</strong>
                          <div className="cart-item__counter">
                            <button onClick={() => changeCartQuantity(item.id, -1)} aria-label="수량 감소">−</button>
                            <b>{item.quantity}</b>
                            <button onClick={() => changeCartQuantity(item.id, 1)} aria-label="수량 증가">+</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cart-panel__footer">
                    <div><span>합계</span><strong>{cartTotal.toLocaleString()}원</strong></div>
                    <CartPointsControls currentUser={currentUser} cartTotal={cartTotal} pointsToUse={pointsToUse} setPointsToUse={setPointsToUse} />
                    <a className="cart-panel__more" href="/shop" onClick={() => setCartOpen(false)}>다른 상품 담기</a>
                    <div className="cart-panel__actions">
                      <button className="cart-panel__add" onClick={() => setCartOpen(false)}>장바구니 담기</button>
                      <button className="cart-panel__order" onClick={() => setCartOpen(false)}>주문하기</button>
                    </div>
                  </div>
                </>
              )}
            </aside>
          </div>
        )}
        <BenefitModal open={benefitOpen} onClose={() => setBenefitOpen(false)} onOpenPoints={() => { setBenefitOpen(false); setPointsOpen(true) }} />
        <PointsModal open={pointsOpen} onClose={() => setPointsOpen(false)} onLogout={logout} points={currentUser?.points ?? 0} history={currentUser?.pointsHistory ?? []} />
      </div>
    )
  }

  if (window.location.pathname === '/shop') {
    const shopCategory = new URLSearchParams(window.location.search).get('category')
    const shopProducts = shopCategory
      ? products.filter((product) => product.category === shopCategory)
      : products
    return (
      <div className="app shop-page" id="top">
        <div className="notice">
          <span>첫 주문 구매금액의 5% 적립</span>
          <b>WELCOME Mung-shop</b>
          <button className="notice-link" onClick={() => setBenefitOpen(true)}>혜택 보기</button>
        </div>

        <header className="header">
          <a className="brand" href="/" aria-label="멍특템샵 홈">
            <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
          </a>
          <nav className={menuOpen ? 'nav open' : 'nav'}>
            <a href="/" onClick={() => setMenuOpen(false)}>Home</a>
            <a href="/shop" onClick={() => setMenuOpen(false)}>shop</a>
            <a href="/benefit" onClick={() => setMenuOpen(false)}>특가헤택</a>
            <a href="/guide" onClick={() => setMenuOpen(false)}>가이드</a>
            <a href="/#customer-center" onClick={() => setMenuOpen(false)}>고객센터</a>
          </nav>
          <div className="header-actions">
            <button className="icon-button" onClick={() => setSearchOpen(true)} aria-label="검색 열기"><Icon name="search" /></button>
            {!currentUser && <><a className="header-auth" href="/signup">회원가입</a><a className="header-auth" href="/login">로그인</a></>}
            {currentUser ? (
              <button className="header-user" onClick={() => setPointsOpen(true)}><Icon name="user" /><b>{currentUser.name}</b></button>
            ) : (
              <button className="icon-button desktop-only" aria-label="회원 정보"><Icon name="user" /></button>
            )}
            <button className="icon-button cart" onClick={() => setCartOpen(true)} aria-label={`장바구니 ${cartCount}개`}><Icon name="bag" /><span>{cartCount}</span></button>
            <button className="icon-button menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="메뉴 열기"><Icon name="menu" /></button>
          </div>
        </header>

        <main className="shop-page-main">
          {!shopCategory ? (
            <section className="section categories shop-categories-only" id="shop-categories">
              <div className="section-heading">
                <div><p>SHOP BY CATEGORY</p><h2>카테고리별 쇼핑</h2></div>
              </div>
              <div className="category-grid">
                {categories.slice(0, 2).map((category) => (
                  <a className="category-card" href={`/shop?category=${encodeURIComponent(category.name)}`} key={category.name}>
                    <div><img src={category.image} alt="" /><span>0{categories.indexOf(category) + 1}</span></div>
                    <h3>{category.name}</h3>
                    <p>{category.sub}</p>
                  </a>
                ))}
              </div>
            </section>
          ) : (
            <section className="section shop-category-products">
              <div className="section-heading">
                <div><p>SHOP CATEGORY</p><h2>{shopCategory} 상품</h2></div>
                <a href="/shop">카테고리로 돌아가기</a>
              </div>
              <div className="product-grid">
                {shopProducts.map((product) => (
                  <article
                    className="product-card"
                    key={product.id}
                    role="link"
                    tabIndex={0}
                    onClick={() => { window.location.href = `/product/${product.id}` }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        window.location.href = `/product/${product.id}`
                      }
                    }}
                  >
                    <div className="product-image">
                      <img src={product.image} alt={product.name} />
                      <span className="badge">{product.badge}</span>
                      <button className={liked.includes(product.id) ? 'heart liked' : 'heart'} onClick={(event) => { event.stopPropagation(); toggleLike(product.id) }} aria-label="찜하기"><Icon name="heart" /></button>
                      <button className="quick-add" onClick={(event) => { event.stopPropagation(); addToCart(product); setCartOpen(true) }}>장바구니 담기</button>
                    </div>
                    <div className="product-info">
                      <p>{product.category} <span>· {product.option}</span></p>
                      <h3>{product.name}</h3>
                      <div className="rating">★ {product.rating} <span>리뷰 {product.reviews}</span></div>
                      <div className="price"><strong>{product.price.toLocaleString()}원</strong>{product.oldPrice && <del>{product.oldPrice.toLocaleString()}원</del>}</div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </main>

        <footer className="site-footer" id="customer-center">
          <div className="footer-top">
            <a className="brand footer-brand" href="/">
              <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
            </a>
            <div className="footer-info">
              <p>상호: 멍 득템 | 대표자명: 정동일</p>
              <p>사업자등록번호:123-45-67890 | 통신판매업신고번호: 제 1234-경기-5678 호</p>
              <p>개인정보책임관리자: 정동일 | 경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019</p>
              <p>support@mung-deuktem.co.kr | 070-4833-6890</p>
            </div>
            <nav className="footer-links" aria-label="푸터 메뉴">
              <a href="#top">교환/환불 정책</a>
              <a href="#top">이용약관</a>
              <a href="#top">개인정보처리방침</a>
            </nav>
          </div>
          <div className="footer-copyright">Copyright © 2026 mung-deuktem.shop All rights reserved</div>
        </footer>

        {searchOpen && (
          <div className="search-overlay" role="dialog" aria-modal="true" aria-label="상품 검색">
            <button className="close" onClick={() => setSearchOpen(false)} aria-label="닫기"><Icon name="close" /></button>
            <div>
              <p>WHAT ARE YOU LOOKING FOR?</p>
              <div className="search-field"><Icon name="search" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="상품명 또는 카테고리 검색" /></div>
              <a className="button dark" href="/#products" onClick={() => setSearchOpen(false)}>검색 결과 보기</a>
            </div>
          </div>
        )}

        {cartOpen && (
          <div className="cart-overlay" role="dialog" aria-modal="true" aria-label="장바구니">
            <button className="cart-backdrop" onClick={() => setCartOpen(false)} aria-label="장바구니 닫기" />
            <aside className="cart-panel">
              <div className="cart-panel__header">
                <h2>장바구니 <span>{cartCount}</span></h2>
                <button onClick={() => setCartOpen(false)} aria-label="닫기"><Icon name="close" /></button>
              </div>
              {cartItems.length === 0 ? (
                <div className="cart-empty">담은 상품이 없습니다.</div>
              ) : (
                <>
                  <div className="cart-list">
                    {cartItems.map((item) => (
                      <div className="cart-item" key={item.id}>
                        <img src={item.image} alt={item.name} />
                        <div>
                          <h3>{item.name}</h3><p>{item.option}</p><strong>{item.price.toLocaleString()}원</strong>
                          <div className="cart-item__counter">
                            <button onClick={() => changeCartQuantity(item.id, -1)} aria-label="수량 감소">−</button>
                            <b>{item.quantity}</b>
                            <button onClick={() => changeCartQuantity(item.id, 1)} aria-label="수량 증가">+</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cart-panel__footer">
                    <div><span>합계</span><strong>{cartTotal.toLocaleString()}원</strong></div>
                    <CartPointsControls currentUser={currentUser} cartTotal={cartTotal} pointsToUse={pointsToUse} setPointsToUse={setPointsToUse} />
                    <a className="cart-panel__more" href="/shop" onClick={() => setCartOpen(false)}>다른 상품 담기</a>
                    <div className="cart-panel__actions">
                      <button className="cart-panel__add" onClick={() => setCartOpen(false)}>장바구니 담기</button>
                      <button className="cart-panel__order" onClick={() => { setCartOpen(false); setShippingOpen(true) }}>주문하기</button>
                    </div>
                  </div>
                </>
              )}
            </aside>
          </div>
        )}
        <BenefitModal open={benefitOpen} onClose={() => setBenefitOpen(false)} onOpenPoints={() => { setBenefitOpen(false); setPointsOpen(true) }} />
        <PointsModal open={pointsOpen} onClose={() => setPointsOpen(false)} onLogout={logout} points={currentUser?.points ?? 0} history={currentUser?.pointsHistory ?? []} />
      </div>
    )
  }

  return (
    <div className="app" id="top">
      <div className="notice">
        <span>첫 주문 구매금액의 5% 적립</span>
        <b>WELCOME Mung-shop</b>
        <button className="notice-link" onClick={() => setBenefitOpen(true)}>혜택 보기</button>
      </div>

      <header className="header">
        <a className="brand" href="#top" aria-label="멍특템샵 홈">
          <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
        </a>
        <nav className={menuOpen ? 'nav open' : 'nav'}>
          <a href="#top" onClick={(event) => scrollToSection(event, 'top')}>Home</a>
          <a href="/shop" onClick={() => setMenuOpen(false)}>shop</a>
          <a href="/benefit" onClick={() => setMenuOpen(false)}>특가헤택</a>
          <a href="/guide" onClick={() => setMenuOpen(false)}>가이드</a>
          <a href="#customer-center" onClick={() => setMenuOpen(false)}>고객센터</a>
        </nav>
        <div className="header-actions">
          <button className="icon-button" onClick={() => setSearchOpen(true)} aria-label="검색 열기"><Icon name="search" /></button>
          {!currentUser && <><a className="header-auth" href="/signup">회원가입</a><a className="header-auth" href="/login">로그인</a></>}
          {currentUser ? (
            <button className="header-user" onClick={() => setPointsOpen(true)}><Icon name="user" /><b>{currentUser.name}</b></button>
          ) : (
            <button className="icon-button desktop-only" aria-label="회원 정보"><Icon name="user" /></button>
          )}
          <button className="icon-button cart" onClick={() => setCartOpen(true)} aria-label={`장바구니 ${cartCount}개`}><Icon name="bag" /><span>{cartCount}</span></button>
          <button className="icon-button menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="메뉴 열기"><Icon name="menu" /></button>
        </div>
      </header>

      <section className="top-banner" aria-label="매장 배너">
        <img src="/images/site/베너.jpg" alt="멍특템샵 매장과 반려견" />
      </section>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">GOOD DAYS START WITH MORI</p>
            <h1>반려인의 일상을<br/><em>더 따뜻하게.</em></h1>
            <p className="hero-text">매일 함께하는 시간에 어울리는 사료, 간식, 생활용품을 엄선했습니다.</p>
            <div className="hero-buttons">
              <a className="button dark" href="#products">SHOP NOW <Icon name="arrow" /></a>
              <a className="text-link" href="/guide">케어 가이드 보기</a>
            </div>
          </div>
          <div className="hero-image">
            <img src="https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=1400&q=90" alt="산책하는 강아지 두 마리" />
            <div className="hero-stamp">DAILY<br/>GOODNESS</div>
          </div>
        </section>

        <section className="benefit" id="benefit">
          <div className="benefit-title">
            <p>MEMBER BENEFIT</p>
            <h2>모리포유와 시작하는 좋은 습관</h2>
          </div>
          <div className="benefit-grid">
            <article><b>01</b><h3>신규 가입 10% 할인</h3><p>첫 주문 시 즉시 적용되는 웰컴 쿠폰</p></article>
            <article><b>02</b><h3>리뷰 포인트 적립</h3><p>포토 리뷰 작성 시 500 포인트 지급</p></article>
            <article><b>03</b><h3>오늘 출발</h3><p>오후 2시 전 주문 시 당일 발송</p></article>
          </div>
        </section>

        <section className="section categories" id="categories">
          <div className="section-heading">
            <div><p>SHOP BY CATEGORY</p><h2>카테고리별 쇼핑</h2></div>
            <a href="#products">전체 보기 <Icon name="arrow" /></a>
          </div>
          <div className="category-grid">
            {categories.map((category) => (
              <a className="category-card" href="#products" key={category.name} onClick={() => setFilter(category.name === '사료' || category.name === '간식' || category.name === '영양제' ? category.name : '전체')}>
                <div><img src={category.image} alt="" /><span>0{categories.indexOf(category) + 1}</span></div>
                <h3>{category.name}</h3>
                <p>{category.sub}</p>
              </a>
            ))}
          </div>
        </section>

        <section className="advice" id="advice">
          <div className="advice-heading">
            <p>MORI JOURNAL &amp; CARE ADVICE</p>
            <h2>반려견 케어 가이드</h2>
            <span>건강한 영양 급여부터 계절별 산책 팁까지, 모리포유의 생활 가이드</span>
          </div>
          <div className="advice-grid">
            <article className="advice-featured">
              <img src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1400&q=85" alt="여름 산책을 준비하는 반려견" />
              <div className="advice-featured__copy">
                <p><b>FEATURED</b><span>·</span>2026. 06. 18</p>
                <h3>여름철 산책과 영양 급여 가이드</h3>
                <p>더운 날씨에는 산책 시간과 물 섭취를 어떻게 조절해야 할까요. 반려견의 건강을 위한 여름 생활 가이드입니다.</p>
                <a href="#advice">SEE ALL <Icon name="arrow" /></a>
              </div>
            </article>
            <div className="advice-list">
              <article>
                <img src="https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=700&q=85" alt="산책하는 반려견" />
                <div><p>NEW · 2026. 05. 22</p><h3>반려견과 안전하게 산책하는 법</h3><span>날씨와 장소에 맞춘 산책 준비와 무리하지 않는 운동법을 확인하세요.</span></div>
              </article>
              <article>
                <img src="https://images.unsplash.com/photo-1530281700549-e82e7bf110d6?auto=format&fit=crop&w=700&q=85" alt="실내에서 놀고 있는 반려견" />
                <div><p>2026. 04. 14</p><h3>집에서도 즐기는 노즈워크</h3><span>후각 놀이로 지루함을 줄이고 집중력을 높이는 간단한 활동을 소개합니다.</span></div>
              </article>
              <article>
                <img src="https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=700&q=85" alt="간식을 기다리는 반려견" />
                <div><p>2026. 03. 09</p><h3>간식 급여 전 체크리스트</h3><span>칼로리와 알레르기 성분을 확인하고 급여량을 조절하는 방법을 알아보세요.</span></div>
              </article>
              <article>
                <img src="https://images.unsplash.com/photo-1568640347023-a616a30bc3bd?auto=format&fit=crop&w=700&q=85" alt="반려견 사료" />
                <div><p>2026. 02. 28</p><h3>우리 아이에게 맞는 사료 고르기</h3><span>연령과 활동량에 맞는 식단을 선택하기 위한 기본 기준을 정리했습니다.</span></div>
              </article>
            </div>
          </div>
        </section>

        <section className="section products" id="products">
          <div className="section-heading">
            <div><p>CURATED FOR EVERYDAY</p><h2>멍 득템 추천 제품</h2></div>
            <div className="filter-list" aria-label="상품 필터">
              {['전체', '사료', '간식'].map((item) => <button className={filter === item ? 'active' : ''} onClick={() => setFilter(item)} key={item}>{item}</button>)}
            </div>
          </div>
          <div className="product-grid">
            {visibleProducts.map((product) => (
              <article
                className="product-card"
                key={product.id}
                role="link"
                tabIndex={0}
                onClick={() => { window.location.href = `/product/${product.id}` }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    window.location.href = `/product/${product.id}`
                  }
                }}
              >
                <div className="product-image">
                  <img src={product.image} alt={product.name} />
                  <span className="badge">{product.badge}</span>
                  <button className={liked.includes(product.id) ? 'heart liked' : 'heart'} onClick={(event) => { event.stopPropagation(); toggleLike(product.id) }} aria-label="찜하기"><Icon name="heart" /></button>
                  <button className="quick-add" onClick={(event) => { event.stopPropagation(); addToCart(product) }}>장바구니 담기</button>
                </div>
                <div className="product-info">
                  <p>{product.category} <span>· {product.option}</span></p>
                  <h3>{product.name}</h3>
                  <div className="rating">★ {product.rating} <span>리뷰 {product.reviews}</span></div>
                  <div className="price"><strong>{product.price.toLocaleString()}원</strong>{product.oldPrice && <del>{product.oldPrice.toLocaleString()}원</del>}</div>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="site-footer" id="customer-center">
        <div className="footer-top">
          <a className="brand footer-brand" href="#top">
            <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
          </a>
          <div className="footer-info">
            <p>상호: 멍 득템 | 대표자명: 정동일</p>
            <p>사업자등록번호:123-45-67890 | 통신판매업신고번호: 제 1234-경기-5678 호</p>
            <p>개인정보책임관리자: 정동일 | 경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019</p>
            <p>support@mung-deuktem.co.kr | 070-4833-6890</p>
          </div>
          <nav className="footer-links" aria-label="푸터 메뉴">
            <a href="#top">교환/환불 정책</a>
            <a href="#top">이용약관</a>
            <a href="#top">개인정보처리방침</a>
          </nav>
        </div>
        <div className="footer-copyright">Copyright © 2026 mung-deuktem.shop All rights reserved</div>
      </footer>

      {searchOpen && (
        <div className="search-overlay" role="dialog" aria-modal="true" aria-label="상품 검색">
          <button className="close" onClick={() => setSearchOpen(false)} aria-label="닫기"><Icon name="close" /></button>
          <div>
            <p>WHAT ARE YOU LOOKING FOR?</p>
            <div className="search-field"><Icon name="search" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="상품명 또는 카테고리 검색" /></div>
            <button className="button dark" onClick={() => { setSearchOpen(false); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }) }}>검색 결과 보기</button>
          </div>
        </div>
      )}

      {cartOpen && (
        <div className="cart-overlay" role="dialog" aria-modal="true" aria-label="장바구니">
          <button className="cart-backdrop" onClick={() => setCartOpen(false)} aria-label="장바구니 닫기" />
          <aside className="cart-panel">
            <div className="cart-panel__header">
              <h2>장바구니 <span>{cartCount}</span></h2>
              <button onClick={() => setCartOpen(false)} aria-label="닫기"><Icon name="close" /></button>
            </div>
            {cartItems.length === 0 ? (
              <div className="cart-empty">담은 상품이 없습니다.</div>
            ) : (
              <>
                <div className="cart-list">
                  {cartItems.map((item) => (
                    <div className="cart-item" key={item.id}>
                      <img src={item.image} alt={item.name} />
                      <div>
                        <h3>{item.name}</h3><p>{item.option}</p><strong>{item.price.toLocaleString()}원</strong>
                        <div className="cart-item__counter">
                          <button onClick={() => changeCartQuantity(item.id, -1)} aria-label="수량 감소">−</button>
                          <b>{item.quantity}</b>
                          <button onClick={() => changeCartQuantity(item.id, 1)} aria-label="수량 증가">+</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="cart-panel__footer">
                  <div><span>합계</span><strong>{cartTotal.toLocaleString()}원</strong></div>
                  <CartPointsControls currentUser={currentUser} cartTotal={cartTotal} pointsToUse={pointsToUse} setPointsToUse={setPointsToUse} />
                  <a className="cart-panel__more" href="/shop" onClick={() => setCartOpen(false)}>다른 상품 담기</a>
                  <div className="cart-panel__actions">
                    <button className="cart-panel__add" onClick={() => setCartOpen(false)}>장바구니 담기</button>
                    <button className="cart-panel__order" onClick={completeOrder}>주문하기</button>
                  </div>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
      <BenefitModal open={benefitOpen} onClose={() => setBenefitOpen(false)} onOpenPoints={() => { setBenefitOpen(false); setPointsOpen(true) }} />
      <PointsModal open={pointsOpen} onClose={() => setPointsOpen(false)} onLogout={logout} points={currentUser?.points ?? 0} history={currentUser?.pointsHistory ?? []} />
    </div>
  )
     

          </nav>
          <div className="header-actions">
            <button className="icon-button" onClick={() => setSearchOpen(true)} aria-label="검색 열기"><Icon name="search" /></button>
            {!currentUser && <><a className="header-auth" href="/signup">회원가입</a><a className="header-auth" href="/login">로그인</a></>}
            {currentUser ? (
              <button className="header-user" onClick={() => setPointsOpen(true)}><Icon name="user" /><b>{currentUser.name}</b></button>
            ) : (
              <button className="icon-button desktop-only" aria-label="회원 정보"><Icon name="user" /></button>
            )}
            <button className="icon-button cart" onClick={() => setCartOpen(true)} aria-label={`장바구니 ${cartCount}개`}><Icon name="bag" /><span>{cartCount}</span></button>
            <button className="icon-button menu-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="메뉴 열기"><Icon name="menu" /></button>
          </div>
        </header>

        <main className="shop-page-main">
          <section className="advice" id="advice">
            <div className="advice-heading">
              <p>MORI JOURNAL &amp; CARE ADVICE</p>
              <h2>반려견 케어 가이드</h2>
              <span>건강한 영양 급여부터 계절별 산책 팁까지, 모리포유의 생활 가이드</span>
            </div>
            <div className="advice-grid">
              <article className="advice-featured">
                <img src="https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=1400&q=85" alt="여름 산책을 준비하는 반려견" />
                <div className="advice-featured__copy">
                  <p><b>FEATURED</b><span>·</span>2026. 06. 18</p>
                  <h3>여름철 산책과 영양 급여 가이드</h3>
                  <p>더운 날씨에는 산책 시간과 물 섭취를 어떻게 조절해야 할까요. 반려견의 건강을 위한 여름 생활 가이드입니다.</p>
                  <a href="#advice">SEE ALL <Icon name="arrow" /></a>
                </div>
              </article>
              <div className="advice-list">
                <article>
                  <img src="https://images.unsplash.com/photo-1548199973-03cce0bbc87b?auto=format&fit=crop&w=700&q=85" alt="산책하는 반려견" />
                  <div><p>NEW · 2026. 05. 22</p><h3>반려견과 안전하게 산책하는 법</h3><span>날씨와 장소에 맞춘 산책 준비와 무리하지 않는 운동법을 확인하세요.</span></div>
                </article>
                <article>
                  <img src="https://images.unsplash.com/photo-1530281700549-e82e7bf110d6?auto=format&fit=crop&w=700&q=85" alt="실내에서 놀고 있는 반려견" />
                  <div><p>2026. 04. 14</p><h3>집에서도 즐기는 노즈워크</h3><span>후각 놀이로 지루함을 줄이고 집중력을 높이는 간단한 활동을 소개합니다.</span></div>
                </article>
                <article>
                  <img src="https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=700&q=85" alt="간식을 기다리는 반려견" />
                  <div><p>2026. 03. 09</p><h3>간식 급여 전 체크리스트</h3><span>칼로리와 알레르기 성분을 확인하고 급여량을 조절하는 방법을 알아보세요.</span></div>
                </article>
                <article>
                  <img src="https://images.unsplash.com/photo-1568640347023-a616a30bc3bd?auto=format&fit=crop&w=700&q=85" alt="반려견 사료" />
                  <div><p>2026. 02. 28</p><h3>우리 아이에게 맞는 사료 고르기</h3><span>연령과 활동량에 맞는 식단을 선택하기 위한 기본 기준을 정리했습니다.</span></div>
                </article>
              </div>
            </div>
          </section>
        </main>

        <footer className="site-footer" id="customer-center">
          <div className="footer-top">
            <a className="brand footer-brand" href="/">
              <img className="brand-logo" src="/images/site/logo3.png" alt="멍특템샵" />
            </a>
            <div className="footer-info">
              <p>상호: 멍 득템 | 대표자명: 정동일</p>
              <p>사업자등록번호:123-45-67890 | 통신판매업신고번호: 제 1234-경기-5678 호</p>
              <p>개인정보책임관리자: 정동일 | 경기도 남양주시 다산순환로 20 다산현대프리미어캠퍼스몰 6층 AA-06-019</p>
              <p>support@mung-deuktem.co.kr | 070-4833-6890</p>
            </div>
            <nav className="footer-links" aria-label="푸터 메뉴">
              <a href="/">교환/환불 정책</a>
              <a href="/">이용약관</a>
              <a href="/">개인정보처리방침</a>
            </nav>
          </div>
          <div className="footer-copyright">Copyright © 2026 mung-deuktem.shop All rights reserved</div>
        </footer>

        {searchOpen && (
          <div className="search-overlay" role="dialog" aria-modal="true" aria-label="상품 검색">
            <button className="close" onClick={() => setSearchOpen(false)} aria-label="닫기"><Icon name="close" /></button>
            <div>
              <p>WHAT ARE YOU LOOKING FOR?</p>
              <div className="search-field"><Icon name="search" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="상품명 또는 카테고리 검색" /></div>
              <button className="button dark" onClick={() => { setSearchOpen(false) }}>검색 결과 보기</button>
            </div>
          </div>
        )}

        {cartOpen && (
          <div className="cart-overlay" role="dialog" aria-modal="true" aria-label="장바구니">
            <button className="cart-backdrop" onClick={() => setCartOpen(false)} aria-label="장바구니 닫기" />
            <aside className="cart-panel">
              <div className="cart-panel__header">
                <h2>장바구니 <span>{cartCount}</span></h2>
                <button onClick={() => setCartOpen(false)} aria-label="닫기"><Icon name="close" /></button>
              </div>
              {cartItems.length === 0 ? (
                <div className="cart-empty">담은 상품이 없습니다.</div>
              ) : (
                <>
                  <div className="cart-list">
                    {cartItems.map((item) => (
                      <div className="cart-item" key={item.id}>
                        <img src={item.image} alt={item.name} />
                        <div>
                          <h3>{item.name}</h3><p>{item.option}</p><strong>{item.price.toLocaleString()}원</strong>
                          <div className="cart-item__counter">
                            <button onClick={() => changeCartQuantity(item.id, -1)} aria-label="수량 감소">−</button>
                            <b>{item.quantity}</b>
                            <button onClick={() => changeCartQuantity(item.id, 1)} aria-label="수량 증가">+</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cart-panel__footer">
                    <div><span>합계</span><strong>{cartTotal.toLocaleString()}원</strong></div>
                    <CartPointsControls currentUser={currentUser} cartTotal={cartTotal} pointsToUse={pointsToUse} setPointsToUse={setPointsToUse} />
                    <a className="cart-panel__more" href="/shop" onClick={() => setCartOpen(false)}>다른 상품 담기</a>
                    <div className="cart-panel__actions">
                      <button className="cart-panel__add" onClick={() => setCartOpen(false)}>장바구니 담기</button>
                      <button className="cart-panel__order" onClick={() => { setCartOpen(false); setShippingOpen(true) }}>주문하기</button>
                    </div>
                  </div>
                </>
              )}
            </aside>
          </div>
        )}
        <BenefitModal open={benefitOpen} onClose={() => setBenefitOpen(false)} onOpenPoints={() => { setBenefitOpen(false); setPointsOpen(true) }} />
        <PointsModal open={pointsOpen} onClose={() => setPointsOpen(false)} onLogout={logout} points={currentUser?.points ?? 0} history={currentUser?.pointsHistory ?? []} />
        {shippingOpen && (
          <div className="shipping-overlay" role="dialog" aria-modal="true" aria-label="배송정보 입력">
            <div className="shipping-panel" style={{ maxWidth: '480px', margin: '0 auto' }}>
              <button className="close" onClick={() => { setShippingOpen(false); setOrderCompleted(false) }} aria-label="닫기">
                <Icon name="close" />
              </button>
              {orderCompleted ? (
                <>
                  <h2>주문완료</h2>
                  <div style={{ textAlign: 'center', marginTop: '30px' }}>
                    <p style={{ fontSize: '14px', marginBottom: '24px' }}>주문이 정상적으로 완료되었습니다.</p>
                    <button
                      onClick={() => {
                        setPointsToUse(0)
                        setCartItems([])
                        sessionStorage.removeItem('shop-cart')
                        setShippingOpen(false)
                        setOrderCompleted(false)
                        setOrderStatus('')
                      }}
                      style={{
                        height: '44px',
                        border: '1px solid #a94d31',
                        borderRadius: '999px',
                        background: 'white',
                        color: '#a94d31',
                        cursor: 'pointer',
                        fontSize: '11px',
                      }}
                    >
                      쇼핑 계속하기
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h2>배송 정보 입력</h2>
                  <form
                    style={{
                      display: 'grid',
                      gap: '16px',
                      marginBottom: '24px',
                    }}
                    onSubmit={e => {
                      e.preventDefault()
                      const formData = new FormData(e.target)
                      setShippingForm({
                        recipientName: formData.get('recipientName') || '',
                        phone: formData.get('phone') || '',
                        postcode: formData.get('postcode') || '',
                        address: formData.get('address') || '',
                        addressDetail: formData.get('addressDetail') || '',
                        request: formData.get('request') || '',
                      })
                      setOrderCompleted(true)
                    }}
                  >
                    <div style={{ display: 'grid', gap: '12px' }}>
                      <div>
                        <label>수령인 이름 <span style={{ color: '#a94d31' }}>*</span></label>
                        <input
                          type="text"
                          value={shippingForm.recipientName}
                          onChange={(e) =>
                            setShippingForm({ ...shippingForm, recipientName: e.target.value })
                          }
                          required
                          placeholder="받는 분 성함"
                        />
                      </div>
                      <div>
                        <label>연락처 <span style={{ color: '#a94d31' }}>*</span></label>
                        <input
                          type="tel"
                          value={shippingForm.phone}
                          onChange={(e) =>
                            setShippingForm({ ...shippingForm, phone: e.target.value })
                          }
                          required
                          placeholder="010-1234-5678"
                        />
                      </div>
                      <div>
                        <label>우편번호</label>
                        <input
                          type="text"
                          value={shippingForm.postcode}
                          onChange={(e) =>
                            setShippingForm({ ...shippingForm, postcode: e.target.value })
                          }
                          placeholder="예: 12345"
                        />
                        <button
                          style={{
                            marginLeft: '8px',
                            height: '32px',
                            border: '1px solid #ddd',
                            borderRadius: '6px',
                            cursor: 'pointer',
                          }}
                          onClick={() => window.open('/', '_blank')}
                        >
                          주소찾기
                        </button>
                      </div>
                      <div>
                        <label>주소</label>
                        <input
                          type="text"
                          value={shippingForm.address}
                          onChange={(e) =>
                            setShippingForm({ ...shippingForm, address: e.target.value })
                          }
                          placeholder="도로명 주소"
                          required
                        />
                        <input
                          type="text"
                          value={shippingForm.addressDetail}
                          onChange={(e) =>
                            setShippingForm({ ...shippingForm, addressDetail: e.target.value })
                          }
                          placeholder="상세 주소(동호실 등)"
                        />
                      </div>
                      <div>
                        <label>배송 요청사항</label>
                        <input
                          type="text"
                          value={shippingForm.request || ''}
                          onChange={(e) =>
                            setShippingForm({ ...shippingForm, request: e.target.value })
                          }
                          placeholder="예: 문 앞에 놓아주세요, 경비실에 맡겨주세요"
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        type="button"
                        style={{
                          height: '44px',
                          border: '1px solid #a94d31',
                          borderRadius: '999px',
                          background: 'white',
                          color: '#a94d31',
                          cursor: 'pointer',
                          fontSize: '11px',
                        }}
                        onClick={() => window.location.href = '/'}
                      >
                        취소
                      </button>
                      <button
                        type="submit"
                        style={{
                          height: '44px',
                          border: '1px solid #a94d31',
                          borderRadius: '999px',
                          background: '#a94d31',
                          color: 'white',
                          cursor: 'pointer',
                          fontSize: '11px',
                        }}
                      >
                        주문확인
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }
}
export default App
