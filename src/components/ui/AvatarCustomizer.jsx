import { useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import AvatarModel from '../avatar/AvatarModel';
import { useGameStore } from '../../store/gameStore';
import {
  BODY_TYPES, SKIN_TONES, HAIR_STYLES, HAIR_COLORS,
  EYE_COLORS, TOP_STYLES, TOP_COLORS, BOTTOM_STYLES,
  BOTTOM_COLORS, ACCESSORIES, FACE_SLIDERS,
} from '../../utils/avatarConfig';
import { getHttpBearer, isTicketTabSession } from '../../services/tokenStorage';
import {
  PHOTO_TEXT, PHOTO_ACCEPT, photoFileProblem, squareCrop, encodeUnderTarget, uploadBody, uploadResultText,
} from '../../utils/avatarUpload';
import { forgetAvatar, ownMasterAvatarRef } from '../../utils/avatarService';
// 2026-10-10 (round 3) — "Customize Avatar" from a LIVE tournament seat keeps
// the seat in play, absent: the customizer offers Return to tournament (the
// lobby banner's P-c path), never an empty table screen.
import { useTournamentSeatStore, TOURNAMENT_ABSENT_LIMP_NOTE } from '../../store/tournamentSeatStore';
import { returnToTournament } from '../../services/tournamentReturn';
import { fetchWithTimeout } from '../../utils/fetchWithTimeout';
import { API_BASE as MASTER_API } from '../../config';
import './AvatarCustomizer.css';

/* Upgrade #6: Preset seat-circle colors */
// R3 (K3-8) — no red / rose swatches (those two are sky blue and gold).
const SEAT_COLORS = [
  '#6366f1','#8b5cf6','#ec4899','#f59e0b',
  '#10b981','#3b82f6','#0ea5e9','#3b82f6',
  '#84cc16','#f97316','#d4a017','#3b82f6',
];

export default function AvatarCustomizer() {
  const avatar = useGameStore((s) => s.avatar);
  const updateAvatar = useGameStore((s) => s.updateAvatar);
  const updateFaceShape = useGameStore((s) => s.updateFaceShape);
  const resetAvatar = useGameStore((s) => s.resetAvatar);
  const setScreen = useGameStore((s) => s.setScreen);
  const awaySeats = useTournamentSeatStore((s) => s.awaySeats);
  const tournamentReturning = useTournamentSeatStore((s) => s.returning);
  const tournamentNotice = useTournamentSeatStore((s) => s.notice);
  const awayTournament = awaySeats && awaySeats.length ? awaySeats[0] : null;

  // Photo moderation status: null | 'uploading' | 'pending' | 'error'.
  // A locally-picked photo is held in `pendingPreview` for the customizer's own
  // preview ONLY — it is NEVER written into the socket-emitted avatar object, so
  // an unmoderated image can't reach the table. It shows table-wide only after
  // admin approval, rendered from the approved master-API avatar (avatarService
  // → GET /avatars/display/:id, which returns approved uploads only).
  const [photoStatus, setPhotoStatus] = useState(null);
  const [photoMessage, setPhotoMessage] = useState('');
  const [pendingPreview, setPendingPreview] = useState(null);

  /* Upgrade #1: photo upload — center-crop to a square (at most 512 px) JPEG of
     at most 400 KB, then submit to the MODERATED master-API pipeline (POST
     /avatars/upload → mime/magic-byte check → Cloud Vision SafeSearch → admin
     approval queue). Fail-closed: not shown table-wide until approved.
     2026-11-26 (PIC-3, DEC-7 a) — the bearer is getHttpBearer() in EVERY tab
     (the raw stored access token is opaque for "Play Online" sessions → 401)
     and the body carries NO user id (the local game-server id named another
     account → 403): the API takes the identity from the token. Errors are
     said here, in blue (utils/avatarUpload.js), never in an alert(). */
  const fileInputRef = useRef(null);
  const showPhotoError = (text) => {
    setPhotoStatus('error');
    setPhotoMessage(text);
    setPendingPreview(null);
  };
  const submitPhotoForModeration = async (dataUrl) => {
    const userId = useGameStore.getState().userId;
    if (!userId) { showPhotoError(PHOTO_TEXT.notSignedIn); return; }
    // 2026-10-10 (F5) — a "Play Online" ticket tab sends only a token of its
    // OWN account (getHttpBearer's ticket-tab rule), never another account's
    // sign-in stored on this browser; without one the upload is not sent.
    const ticketTab = isTicketTabSession();
    const token = getHttpBearer();
    if (!token) {
      showPhotoError(ticketTab ? PHOTO_TEXT.ticketTabNoToken : PHOTO_TEXT.notSignedIn);
      return;
    }
    setPhotoStatus('uploading');
    setPhotoMessage(PHOTO_TEXT.uploading);
    try {
      const res = await fetchWithTimeout(`${MASTER_API}/avatars/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(uploadBody(dataUrl)),
      }, 15000);
      const body = await res.json().catch(() => null);
      const result = uploadResultText(res.status, body);
      if (result.ok) {
        setPhotoStatus('pending');
        setPhotoMessage(result.text);
        // an approved photo is drawn from the API: forget his cached avatar
        if (result.status === 'approved') forgetAvatar(ownMasterAvatarRef());
      } else {
        showPhotoError(result.text);
      }
    } catch {
      showPhotoError(PHOTO_TEXT.network);
    }
  };
  const handlePhotoUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    // 2026-07-06 audit P3 — validate BEFORE processing: guard type + size here
    // so a huge file can't freeze the main thread on decode and a renamed
    // non-image can't reach the upload path. The server remains the
    // moderation authority (mime/magic-byte + Cloud Vision).
    const problem = photoFileProblem(file);
    if (problem) {
      showPhotoError(problem);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => showPhotoError(PHOTO_TEXT.unreadable);
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => showPhotoError(PHOTO_TEXT.unreadable);
      img.onload = () => {
        try {
          const crop = squareCrop(img.width, img.height);
          if (!crop.side) { showPhotoError(PHOTO_TEXT.unreadable); return; }
          const canvas = document.createElement('canvas');
          canvas.width = crop.out; canvas.height = crop.out;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, crop.sx, crop.sy, crop.side, crop.side, 0, 0, crop.out, crop.out);
          const { dataUrl } = encodeUnderTarget((q) => canvas.toDataURL('image/jpeg', q));
          if (!dataUrl || !dataUrl.startsWith('data:image/')) { showPhotoError(PHOTO_TEXT.unreadable); return; }
          // Local preview only — NOT written to the socket-emitted avatar.
          setPendingPreview(dataUrl);
          submitPhotoForModeration(dataUrl);
        } catch {
          showPhotoError(PHOTO_TEXT.unreadable);
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };
  const clearPendingPhoto = () => {
    setPendingPreview(null);
    setPhotoStatus(null);
    setPhotoMessage('');
    // Clear any legacy locally-set photo too so the seat falls back to the
    // moderated/approved avatar rather than an unmoderated table-wide image.
    if (avatar.photo) updateAvatar('photo', null);
  };

  const seatPreview = avatar.seatColor || avatar.skinTone || '#6366f1';

  return (
    <div className="customizer">
      {/* 3D Preview */}
      <div className="customizer-preview">
        <Canvas shadows>
          <PerspectiveCamera makeDefault position={[0, 1, 2]} fov={35} />
          <OrbitControls
            target={[0, 0.7, 0]}
            minDistance={1}
            maxDistance={4}
            enablePan={false}
          />
          <ambientLight intensity={0.5} />
          <pointLight position={[2, 3, 2]} intensity={20} />
          <pointLight position={[-2, 2, -1]} intensity={10} color="#4A90D9" />
          <AvatarModel config={avatar} position={[0, 0, 0]} />
          <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[1.5, 32]} />
            <meshStandardMaterial color="#0c1a44" />
          </mesh>
        </Canvas>
      </div>

      {/* Controls Panel */}
      <div className="customizer-panel">
        {/* R2 (APPUI-25) — a way back that is always on screen (the panel
            scrolls; the action row is at its very end). */}
        <div className="customizer-topbar">
          <h2>Create Your Avatar</h2>
          <button type="button" className="customizer-done-top" onClick={() => setScreen('lobby')}>Done</button>
        </div>

        {/* Upgrade #1: Photo upload — moderated pipeline (pending until approved) */}
        <Section title="Seat Photo">
          <div className="photo-upload-row">
            <div
              className="photo-preview"
              style={{ background: seatPreview }}
              onClick={() => fileInputRef.current?.click()}
            >
              {(pendingPreview || avatar.photo)
                ? <img src={pendingPreview || avatar.photo} alt="avatar" className="photo-preview__img" />
                : <span className="photo-preview__placeholder">📷</span>
              }
            </div>
            <div className="photo-upload-actions">
              <button className="btn-upload" onClick={() => fileInputRef.current?.click()} disabled={photoStatus === 'uploading'}>
                {photoStatus === 'uploading' ? 'Uploading…' : 'Upload Photo'}
              </button>
              {(pendingPreview || avatar.photo) && (
                <button className="btn-remove-photo" onClick={clearPendingPhoto}>
                  Remove
                </button>
              )}
              {photoMessage
                ? <span className="photo-hint" style={{ color: photoStatus === 'error' ? '#93C5FD' : (photoStatus === 'pending' ? '#4ADE80' : '#9fb4d8') }}>{photoMessage}</span>
                : <span className="photo-hint">Photos are reviewed before appearing at the table</span>
              }
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept={PHOTO_ACCEPT}
              style={{ display: 'none' }}
              onChange={handlePhotoUpload}
            />
          </div>
        </Section>

        {/* Upgrade #6: Seat circle color */}
        <Section title="Seat Color">
          <div className="color-row">
            {SEAT_COLORS.map((color) => (
              <button
                key={color}
                className={`color-swatch ${avatar.seatColor === color ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => updateAvatar('seatColor', color)}
              />
            ))}
            <label className="color-swatch color-swatch--custom" title="Custom color" style={{ background: avatar.seatColor && !SEAT_COLORS.includes(avatar.seatColor) ? avatar.seatColor : '#444' }}>
              <span>+</span>
              <input
                type="color"
                value={avatar.seatColor || '#6366f1'}
                onChange={(e) => updateAvatar('seatColor', e.target.value)}
                style={{ opacity: 0, position: 'absolute', width: 0, height: 0 }}
              />
            </label>
          </div>
        </Section>

        {/* Body Type */}
        <Section title="Body Type">
          <div className="option-grid">
            {BODY_TYPES.map((bt) => (
              <button
                key={bt.id}
                className={`option-btn ${avatar.bodyType === bt.id ? 'active' : ''}`}
                onClick={() => updateAvatar('bodyType', bt.id)}
              >
                {bt.label}
              </button>
            ))}
          </div>
        </Section>

        {/* Skin Tone */}
        <Section title="Skin Tone">
          <div className="color-row">
            {SKIN_TONES.map((color) => (
              <button
                key={color}
                className={`color-swatch ${avatar.skinTone === color ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => updateAvatar('skinTone', color)}
              />
            ))}
          </div>
        </Section>

        {/* Face Shape */}
        <Section title="Face Shape">
          {FACE_SLIDERS.map((slider) => (
            <div key={slider.id} className="slider-row">
              <label>{slider.label}</label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={avatar.faceShape[slider.id]}
                onChange={(e) => updateFaceShape(slider.id, parseFloat(e.target.value))}
              />
            </div>
          ))}
        </Section>

        {/* Hair */}
        <Section title="Hair Style">
          <div className="option-grid">
            {HAIR_STYLES.map((h) => (
              <button
                key={h.id}
                className={`option-btn ${avatar.hairStyle === h.id ? 'active' : ''}`}
                onClick={() => updateAvatar('hairStyle', h.id)}
              >
                {h.label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Hair Color">
          <div className="color-row">
            {HAIR_COLORS.map((color) => (
              <button
                key={color}
                className={`color-swatch ${avatar.hairColor === color ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => updateAvatar('hairColor', color)}
              />
            ))}
          </div>
        </Section>

        {/* Eyes */}
        <Section title="Eye Color">
          <div className="color-row">
            {EYE_COLORS.map((color) => (
              <button
                key={color}
                className={`color-swatch ${avatar.eyeColor === color ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => updateAvatar('eyeColor', color)}
              />
            ))}
          </div>
        </Section>

        {/* Clothing - Top */}
        <Section title="Top">
          <div className="option-grid">
            {TOP_STYLES.map((t) => (
              <button
                key={t.id}
                className={`option-btn ${avatar.topStyle === t.id ? 'active' : ''}`}
                onClick={() => updateAvatar('topStyle', t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="color-row" style={{ marginTop: 8 }}>
            {TOP_COLORS.map((color) => (
              <button
                key={color}
                className={`color-swatch ${avatar.topColor === color ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => updateAvatar('topColor', color)}
              />
            ))}
          </div>
        </Section>

        {/* Clothing - Bottom */}
        <Section title="Bottom">
          <div className="option-grid">
            {BOTTOM_STYLES.map((b) => (
              <button
                key={b.id}
                className={`option-btn ${avatar.bottomStyle === b.id ? 'active' : ''}`}
                onClick={() => updateAvatar('bottomStyle', b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
          <div className="color-row" style={{ marginTop: 8 }}>
            {BOTTOM_COLORS.map((color) => (
              <button
                key={color}
                className={`color-swatch ${avatar.bottomColor === color ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => updateAvatar('bottomColor', color)}
              />
            ))}
          </div>
        </Section>

        {/* Accessories */}
        <Section title="Accessories">
          <div className="option-grid">
            {ACCESSORIES.map((a) => (
              <button
                key={a.id}
                className={`option-btn ${avatar.accessory === a.id ? 'active' : ''}`}
                onClick={() => updateAvatar('accessory', a.id)}
              >
                {a.label}
              </button>
            ))}
          </div>
        </Section>

        {/* Actions */}
        <div className="customizer-actions">
          <button className="btn-secondary" onClick={resetAvatar}>
            Reset
          </button>
          {awayTournament ? (
            <>
              <button className="btn-secondary" onClick={() => setScreen('lobby')}>
                Lobby
              </button>
              <button
                className="btn-primary customizer-return-to-tournament"
                disabled={!!tournamentReturning}
                onClick={() => { returnToTournament(awayTournament.key).catch(() => { /* answered in the store */ }); }}
              >
                {tournamentReturning ? 'Returning…' : 'Return to tournament'}
              </button>
            </>
          ) : (
            // R2 (APPUI-25) — "Join Table" opened an EMPTY table screen (no
            // seat): Done saves (every change is already synced) and goes back.
            <button className="btn-primary customizer-done" onClick={() => setScreen('lobby')}>
              Done
            </button>
          )}
        </div>
        {(awayTournament || tournamentNotice) && (
          <div className="customizer-tournament-note" role="status" aria-live="polite" style={{ marginTop: 10, fontSize: 13, lineHeight: 1.45, color: '#cfe0ff', textAlign: 'center' }}>
            {tournamentNotice || `You are still in ${(awayTournament && awayTournament.name) || 'your tournament'}: your hand is folded for you while you are away (${TOURNAMENT_ABSENT_LIMP_NOTE}).`}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="section">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
