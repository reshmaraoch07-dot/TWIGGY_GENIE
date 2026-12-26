"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon } from "./icons";

const PAGES = [["/", "home", "Home"], ["/orders", "orders", "Orders"], ["/profile", "person", "Profile"]] as const;

export type HeaderVoice = { listening: boolean; disabled?: boolean; onToggle: () => void };

/** The top of every page for a logged-in customer. On phones the menu moves to the bottom of the screen, within reach of a thumb. */
export function AppHeader({ city, onHome, voice, children }: { city: string; onHome?: () => void; voice?: HeaderVoice | null; children?: ReactNode }) {
  const path = usePathname();
  const voiceButton = voice === null ? null : voice ? (
    <button type="button" className="menu-voice" aria-pressed={voice.listening} disabled={voice.disabled}
      aria-label={voice.listening ? "Stop listening and edit the message" : "Speak your message"} onClick={voice.onToggle}>
      <Icon name={voice.listening ? "stop" : "mic"} size={24} />
    </button>
  ) : (
    <Link href="/" className="menu-voice" aria-label="Speak to Genie"><Icon name="mic" size={24} /></Link>
  );

  return (
    <header className="app-header">
      <Link href="/" className="brand" onClick={onHome}>Twiggy Genie</Link>
      <nav className="menu" aria-label="Main">
        <Link href="/" aria-current={path === "/" ? "page" : undefined} onClick={onHome}>
          <Icon name="home" size={22} /><span>Home</span>
        </Link>
        {voiceButton}
        {PAGES.slice(1).map(([href, icon, label]) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
            <Icon name={icon} size={22} /><span>{label}</span>
          </Link>
        ))}
      </nav>
      <div className="header-end">
        <Link href="/profile" className="city"><Icon name="pin" />{city}<span className="sr-only">, change your address</span></Link>
        {children}
      </div>
    </header>
  );
}
