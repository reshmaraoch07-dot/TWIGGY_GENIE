"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { CITIES, type City } from "@/server/domain";
import { api } from "./api";
import { Icon } from "./icons";
import { nearestCity } from "./location";

const PAGES = [["/", "home", "Home"], ["/orders", "orders", "Orders"], ["/profile", "person", "Profile"]] as const;

export type HeaderVoice = { listening: boolean; disabled?: boolean; onToggle: () => void };

type Props = {
  city: City;
  address?: string;
  cartCount?: number;
  onHome?: () => void;
  voice?: HeaderVoice | null;
  children?: ReactNode;
};

/** The top of every page for a logged-in customer. On phones the menu moves to the bottom of the screen, within reach of a thumb. */
export function AppHeader({ city, address = "", cartCount, onHome, voice, children }: Props) {
  const path = usePathname();
  const locationDialog = useRef<HTMLDialogElement>(null);
  const [selectedCity, setSelectedCity] = useState<City>(city);
  const [draftAddress, setDraftAddress] = useState(address);
  const [coords, setCoords] = useState<{ lat: number; lng: number }>();
  const [coordsCity, setCoordsCity] = useState<City>();
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [locationNote, setLocationNote] = useState("");

  const openLocation = () => {
    setSelectedCity(city);
    setDraftAddress(address);
    setCoords(undefined);
    setCoordsCity(undefined);
    setLocationError("");
    setLocationNote("");
    locationDialog.current?.showModal();
  };

  const useMyLocation = () => {
    setLocationError("");
    setLocationNote("");
    if (!("geolocation" in navigator)) {
      setLocationError("Your browser doesn't support location.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        const result = nearestCity(point);
        if (!result.ok) {
          setCoords(undefined);
          setCoordsCity(undefined);
          setLocationError(`We don't deliver there yet. The nearest city we serve is ${result.nearest}, which is over 50 km away.`);
          return;
        }
        if (result.city !== selectedCity) {
          setDraftAddress(result.city === city ? address : "");
        }
        setSelectedCity(result.city);
        setCoords(point);
        setCoordsCity(result.city);
        setLocationNote(
          result.city === city
            ? `Located in ${result.city}.`
            : `Located in ${result.city}. Enter your delivery address in ${result.city} below.`,
        );
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) setLocationError("Location access was refused. Choose your city and type your address below.");
        else if (err.code === 2) setLocationError("Couldn't determine your location. Choose your city and type your address below.");
        else if (err.code === 3) setLocationError("Location request timed out. Try again, or choose your city below.");
        else setLocationError("Couldn't get your location. Choose your city and type your address below.");
      },
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  };

  const cityChangedWithCart = selectedCity !== city && (cartCount ?? 0) > 0;

  const saveLocation = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setLocationError("");
    try {
      const point = coords && coordsCity === selectedCity ? coords : undefined;
      await api("/api/profile", "PATCH", {
        city: selectedCity,
        address: draftAddress.trim(),
        ...(point ? { lat: point.lat, lng: point.lng } : {}),
      });
      if (cityChangedWithCart) {
        await api("/api/cart", "DELETE");
      }
      window.location.assign("/");
    } catch (e) {
      setLocationError((e as Error).message);
      setSaving(false);
    }
  };

  const voiceButton = voice === null ? null : voice ? (
    <button type="button" className="menu-voice" aria-pressed={voice.listening} disabled={voice.disabled}
      aria-label={voice.listening ? "Stop listening and edit the message" : "Speak your message"} onClick={voice.onToggle}>
      <Icon name={voice.listening ? "stop" : "mic"} size={24} />
    </button>
  ) : (
    <Link href="/" className="menu-voice" aria-label="Speak to Genie"><Icon name="mic" size={24} /></Link>
  );

  return (
    <>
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
          <button type="button" className="city" onClick={openLocation}>
            <Icon name="pin" />{city}<span className="sr-only">, change your location</span>
          </button>
          {children ?? (cartCount !== undefined && (
            <Link href="/" className="round cart-button header-cart-link"
              aria-label={cartCount === 0 ? "Cart, empty, go to home" : `Cart, ${cartCount} ${cartCount === 1 ? "item" : "items"}, go to home`}>
              <Icon name="cart" />{cartCount > 0 && <span className="num">{cartCount}</span>}
            </Link>
          ))}
        </div>
      </header>
      <dialog ref={locationDialog} className="location-dialog panel" aria-labelledby="location-title"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div className="location-sheet">
          <header>
            <h2 id="location-title">Delivery location</h2>
            <button type="button" className="round" aria-label="Close location dialog" onClick={() => locationDialog.current?.close()}>
              <Icon name="close" />
            </button>
          </header>
          <form onSubmit={saveLocation} className="form">
            <button type="button" className="secondary" disabled={locating || saving} onClick={useMyLocation}>
              {locating ? "Finding your location…" : "Use my location"}
            </button>
            {locationNote && <p className="muted" role="status">{locationNote}</p>}
            <fieldset>
              <legend>City</legend>
              <div className="chips">
                {CITIES.map((c) => (
                  <label key={c} className="chip">
                    <input type="radio" name="city" value={c} checked={selectedCity === c}
                      onChange={() => {
                        if (c !== selectedCity) {
                          setDraftAddress(c === city ? address : "");
                        }
                        setSelectedCity(c);
                        if (c !== coordsCity) setCoords(undefined);
                      }} />
                    {c}
                  </label>
                ))}
              </div>
            </fieldset>
            <label>
              Delivery address{selectedCity !== city ? ` in ${selectedCity}` : ""}
              <textarea name="address" rows={2} autoComplete="street-address" minLength={5} maxLength={300}
                placeholder={selectedCity !== city ? `Enter your delivery address in ${selectedCity}` : undefined}
                value={draftAddress} onChange={(e) => setDraftAddress(e.target.value)} required />
            </label>
            {cityChangedWithCart && (
              <p className="notice" role="status">Changing your city to {selectedCity} will empty your cart.</p>
            )}
            {locationError && <p className="error" role="alert">{locationError}</p>}
            <div className="actions">
              <button type="submit" className="primary" disabled={saving || locating}>
                {saving ? "Saving…" : cityChangedWithCart ? "Save and empty cart" : "Save location"}
              </button>
              <button type="button" className="secondary" disabled={saving} onClick={() => locationDialog.current?.close()}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}
