import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "DevTrace — 개발 과정이 이야기가 되는 곳",
  description: "게임 개발 활동과 개발 일지를 살펴보고, 개발자에게 직접 피드백을 남겨보세요.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>
    <a className="skip-link" href="#main-content">본문으로 건너뛰기</a>
    <header className="site-header">
      <nav aria-label="주 메뉴" className="site-nav">
        <Link className="site-brand" href="/">Dev<span>Trace</span></Link>
        <div className="site-links"><Link href="/explore">프로젝트 탐색</Link><Link href="/projects">내 프로젝트</Link></div>
      </nav>
    </header>
    <div id="main-content" tabIndex={-1}>{children}</div>
    <footer className="site-footer"><span>DevTrace</span><Link href="/explore">공개 프로젝트 탐색</Link></footer>
  </body></html>;
}
