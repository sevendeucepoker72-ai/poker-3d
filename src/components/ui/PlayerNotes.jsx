import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { playerKeyOf } from '../../utils/playerKeys';
import { readPlayerNotes, writePlayerNotes, migratePlayerNote } from '../../services/playerNotesStorage';
import { getReportConfig } from '../../services/reportPlayerService';
import { reportEntryVisible, reportContextOf } from '../../utils/reportPlayer';
import ReportPlayerSheet from './ReportPlayerSheet';

// R3 (APPUI-P3-7) — no red: Shark is blue (tags are stored by id, so old notes follow).
export const COLOR_TAGS = [
  { id: 'fish',   emoji: '🐟', label: 'Fish',      color: '#60D4FF', bg: 'rgba(96,212,255,0.15)' },
  { id: 'reg',    emoji: '🎯', label: 'Reg',       color: '#EAB308', bg: 'rgba(234,179,8,0.15)' },
  { id: 'shark',  emoji: '🦈', label: 'Shark',     color: '#3B82F6', bg: 'rgba(59,130,246,0.15)' },
  { id: 'maniac', emoji: '🔥', label: 'Maniac',    color: '#F97316', bg: 'rgba(249,115,22,0.15)' },
  { id: 'nit',    emoji: '🐢', label: 'Nit',       color: '#A8FFD8', bg: 'rgba(168,255,216,0.1)' },
  { id: 'hero',   emoji: '⭐', label: 'Good play', color: '#4ADE80', bg: 'rgba(74,222,128,0.12)' },
];

export function getNotesFromStorage() {
  return readPlayerNotes();
}

// 2026-11-26 (ON-10, contract online C10) — a note / colour tag belongs to the
// PLAYER, not his name: key `pid:<publicId>` for a seat with the server's
// public id, else the name (bots, older servers). A name-keyed note moves to
// the `pid:` key the first time that seat is seen (never over an existing one),
// so two players with the same name no longer share it.
export function getPlayerTag(playerName, publicId = null) {
  const key = playerKeyOf({ publicId, name: playerName });
  if (!key) return null;
  const notes = getNotesFromStorage();
  const entry = notes[key];
  if (!entry) return null;
  return typeof entry === 'object' ? entry : { note: entry, color: null };
}

function saveNotesToStorage(notes) {
  writePlayerNotes(notes);
}

// 2026-12-11 (player discipline step 7, P7-SPEC.md section 7) - optional
// `reportContext` {tableId, tournamentId, handNumber}: the table the seat was
// tapped at (App snapshots it). "Report player" shows only when poker-server's
// getReportConfig says enabled (ONLINE_REPORTS_ENABLED=1, signed in) AND the
// seat has a real account's public id (never a bot) AND a table is known.
export default function PlayerNotes({ playerName, publicId = null, onClose, reportContext = null }) {
  const [note, setNote] = useState('');
  const [selectedColor, setSelectedColor] = useState(null);
  const [saved, setSaved] = useState(false);
  const [reportConfig, setReportConfig] = useState(null);
  const [reportingId, setReportingId] = useState(null); // the publicId the sheet is open for
  const noteKey = playerKeyOf({ publicId, name: playerName });

  useEffect(() => {
    let live = true;
    getReportConfig()
      .then((cfg) => { if (live) setReportConfig(cfg); })
      .catch(() => { /* hidden */ });
    return () => { live = false; };
  }, []);
  const reportCtx = reportContextOf(reportContext);
  const showReport = !!reportCtx && reportEntryVisible(reportConfig, { publicId });

  useEffect(() => {
    migratePlayerNote(playerName, publicId);
    const entry = getPlayerTag(playerName, publicId);
    setNote(entry?.note || '');
    setSelectedColor(entry?.color || null);
    setSaved(false);
  }, [playerName, publicId]);

  const handleSave = useCallback(() => {
    if (!noteKey) return;
    const notes = getNotesFromStorage();
    if (note.trim() || selectedColor) {
      notes[noteKey] = { note: note.trim(), color: selectedColor };
    } else {
      delete notes[noteKey];
    }
    saveNotesToStorage(notes);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }, [noteKey, note, selectedColor]);

  const handleDelete = useCallback(() => {
    if (!noteKey) return;
    const notes = getNotesFromStorage();
    delete notes[noteKey];
    saveNotesToStorage(notes);
    setNote('');
    setSelectedColor(null);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }, [noteKey]);

  if (!playerName) return null;

  const tagInfo = selectedColor ? COLOR_TAGS.find((t) => t.id === selectedColor) : null;

  return createPortal(
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div
        style={{
          background: 'linear-gradient(135deg, #1a1a4e, #0d0d2a)',
          border: `1px solid ${tagInfo ? tagInfo.color + '66' : 'rgba(255,215,0,0.3)'}`,
          borderRadius: '14px',
          padding: '24px',
          width: 360,
          maxWidth: '92vw',
          maxHeight: '90vh',     // cap height so a long note can't push the modal off-screen
          overflowY: 'auto',     // scroll inside the card instead
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '1.2rem' }}>📝</span>
            <h3 style={{ margin: 0, color: '#E0E0E0', fontSize: '1rem', fontWeight: 600 }}>
              Notes: {playerName}
            </h3>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#888', fontSize: '1.2rem', cursor: 'pointer', lineHeight: 1, padding: '2px 6px' }}>✕</button>
        </div>

        {/* Color tags */}
        <div style={{ marginBottom: '12px' }}>
          <div style={{ color: '#8888AA', fontSize: '0.68rem', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '6px' }}>Player Tag</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {COLOR_TAGS.map((tag) => (
              <button
                key={tag.id}
                onClick={() => setSelectedColor(selectedColor === tag.id ? null : tag.id)}
                title={tag.label}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px',
                  padding: '5px 10px', borderRadius: '6px', border: '1px solid',
                  borderColor: selectedColor === tag.id ? tag.color : 'rgba(255,255,255,0.1)',
                  background: selectedColor === tag.id ? tag.bg : 'rgba(255,255,255,0.03)',
                  color: selectedColor === tag.id ? tag.color : '#8888AA',
                  fontSize: '0.72rem', fontWeight: selectedColor === tag.id ? 700 : 400,
                  cursor: 'pointer', transition: 'all 0.15s',
                }}
              >
                <span>{tag.emoji}</span>
                <span>{tag.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Textarea */}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Write notes about this player…"
          maxLength={1000}
          style={{
            width: '100%', height: 100, maxHeight: '40vh', padding: '10px 12px',
            borderRadius: '8px', border: '1px solid rgba(42,42,74,0.6)',
            background: 'rgba(26,26,46,0.7)', color: '#E0E0E0',
            fontSize: '0.88rem', resize: 'vertical', outline: 'none',
            fontFamily: 'inherit', boxSizing: 'border-box', display: 'block',
            wordBreak: 'break-word', whiteSpace: 'pre-wrap',
          }}
        />

        {/* Actions */}
        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
          <button
            onClick={handleSave}
            style={{
              padding: '8px 20px', borderRadius: '8px', border: 'none',
              background: 'linear-gradient(135deg, #4ADE80, #22C55E)',
              color: '#0A1A0A', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer',
            }}
          >
            Save
          </button>
          {(note || selectedColor) && (
            <button
              onClick={handleDelete}
              style={{
                padding: '8px 16px', borderRadius: '8px',
                border: '1px solid #93C5FD', background: 'transparent',
                color: '#93C5FD', fontSize: '0.85rem', cursor: 'pointer',
              }}
            >
              Clear
            </button>
          )}
          {saved && <span style={{ color: '#4ADE80', fontSize: '0.8rem', marginLeft: 4 }}>Saved!</span>}
          {showReport && (
            <button
              type="button"
              className="report-player-button"
              onClick={() => setReportingId(publicId)}
              style={{
                marginLeft: 'auto', padding: '8px 14px', borderRadius: '8px',
                border: '1px solid #93C5FD', background: 'transparent',
                color: '#93C5FD', fontSize: '0.85rem', cursor: 'pointer',
              }}
            >
              Report player
            </button>
          )}
        </div>
        {showReport && reportingId && reportingId === publicId && (
          <ReportPlayerSheet
            key={reportingId}
            subject={{ publicId, name: playerName }}
            reportContext={reportCtx}
            sections={reportConfig.sections}
            onClose={() => setReportingId(null)}
          />
        )}
      </div>
    </div>,
    document.body
  );
}
