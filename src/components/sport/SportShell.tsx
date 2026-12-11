"use client";

import type { ComponentType, ReactNode } from "react";
import { Activity, ChevronRight, CalendarDays } from "lucide-react";
import styles from "../courtvision/CourtVisionDashboard.module.css";
import SportTabs, { type SportKey } from "./SportTabs";

export type ShellNavItem<V extends string> = { id: V; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> };

/**
 * Derselbe Rahmen wie die NBA-App (Seitenleiste bzw. Kopf am Handy, Menü,
 * Seitentitel), nur für eine andere Sportart.
 */
export default function SportShell<V extends string>({
  sport, sportName, nav, active, onChange, titles, dayInfo, children,
}: {
  sport: SportKey;
  sportName: string;
  nav: ShellNavItem<V>[];
  active: V;
  onChange: (v: V) => void;
  titles: Partial<Record<V, { title: string; text: string }>>;
  dayInfo: string;
  children: ReactNode;
}) {
  const activeLabel = nav.find((n) => n.id === active)?.label ?? "Dashboard";
  const isOverview = active === nav[0]?.id;
  return (
    <div className={styles.dashboard}>
      <div className={styles.shell}>
        <aside className={styles.sidebar}>
          <div className={styles.brand}>
            <div className={styles.brandMark}><Activity size={23} strokeWidth={2.2} /></div>
            <div className={styles.brandCopy}>
              <span className={styles.brandName}>CourtVision</span>
              <span className={styles.brandSub}>{sportName} · Analyse</span>
            </div>
          </div>
          <SportTabs active={sport} />
          <div className={styles.navLabel}>MENÜ</div>
          <nav className={styles.nav} aria-label="Dashboard-Navigation">
            {nav.map((item) => {
              const Icon = item.icon;
              const on = item.id === active;
              return (
                <button key={item.id} type="button" className={`${styles.navButton} ${on ? styles.navButtonActive : ""}`}
                  aria-current={on ? "page" : undefined} onClick={() => onChange(item.id)}>
                  <Icon size={18} strokeWidth={1.9} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className={styles.sidebarBottom}>
            <div className={styles.sidebarToday}>
              <CalendarDays size={20} />
              <div><strong>{sportName} Spieltag</strong><span>{dayInfo}</span></div>
            </div>
            <div className={styles.sidebarFoot}>CourtVision {sportName}<span>Statistik · Analyse · Prognose</span></div>
          </div>
        </aside>

        <main className={styles.main}>
          {!isOverview && (
            <>
              <header className={styles.topbar}>
                <div className={styles.breadcrumb}><span>CourtVision</span><ChevronRight size={14} /><strong>{activeLabel}</strong></div>
                <div className={styles.topbarRight}><span className={styles.topbarNote}>{sportName} · Analyse vor Spielbeginn</span></div>
              </header>
              <section className={styles.pageIntro}>
                <div>
                  <span className={styles.pageEyebrow}><span />COURTVISION {sportName.toUpperCase()}</span>
                  <h1 className={styles.pageTitle}>{titles[active]?.title ?? activeLabel}</h1>
                  <p className={styles.pageDescription}>{titles[active]?.text ?? ""}</p>
                </div>
              </section>
            </>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
