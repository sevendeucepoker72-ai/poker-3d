import { useState, useEffect, useCallback } from 'react';
import { useTableStore, liveTableIds } from '../../store/tableStore';
import { useShownTableStore } from '../../store/shownTableStore';
import { useGameStore } from '../../store/gameStore';
// APP Precision package 5: glass tabs in the table skin (classes only in skin builds)
import { cinematicEnabled } from '../scene/cinematicSkin';
import 'virtual:app-precision-styles/chrome';

const MAX_TABLES = 4;
const appCls = (c) => (cinematicEnabled ? c : undefined);

const tabBarStyle = {
  position: 'fixed',
  // 2026-07-05 mobile audit fix: was top:0 (slid under the notch) with
  // overflow:hidden (clipped the +/table-count controls off-screen when tabs were
  // wide). Offset by the safe-area top inset and let the tab row scroll
  // horizontally instead of clipping. (The .multi-table-tabs override in
  // mobile-overrides.css never applied — this component is inline-styled with no
  // className — so the fix lives here on the authoritative style.)
  top: 'env(safe-area-inset-top, 0px)',
  left: 0,
  right: 0,
  height: '44px', // R2 — room for 44px tap targets
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  padding: '0 8px',
  background: 'linear-gradient(180deg, #0c1a44 0%, #0d0d20 100%)',
  borderBottom: '1px solid #333',
  zIndex: 700,
  overflowX: 'auto',
  overflowY: 'hidden',
  WebkitOverflowScrolling: 'touch',
};

const tabStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '6px 14px',
  minHeight: '40px',
  boxSizing: 'border-box',
  borderRadius: '6px 6px 0 0',
  fontSize: '0.75rem',
  cursor: 'pointer',
  border: '1px solid transparent',
  borderBottom: 'none',
  transition: 'all 0.2s',
  whiteSpace: 'nowrap',
  color: '#888',
  background: 'rgba(255,255,255,0.03)',
};

const tabActiveStyle = {
  ...tabStyle,
  color: '#ffd24a',
  background: 'rgba(255,215,0,0.08)',
  borderColor: '#333',
};

const yourTurnBadge = {
  display: 'inline-block',
  padding: '1px 5px',
  borderRadius: '3px',
  fontSize: '0.6rem',
  fontWeight: 700,
  background: '#4ADE80',
  color: '#0a0a1a',
  animation: 'pulse 1s infinite',
};

const closeBtn = {
  marginLeft: '4px',
  background: 'none',
  border: 'none',
  color: '#888',
  cursor: 'pointer',
  fontSize: '0.9rem',
  minWidth: '32px',
  minHeight: '32px',
  padding: '0 4px',
};

// R2 — a 44px tap target (was 28px).
const addTabBtn = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '44px',
  height: '40px',
  minHeight: '40px',
  borderRadius: '6px 6px 0 0',
  fontSize: '1rem',
  fontWeight: 700,
  cursor: 'pointer',
  border: '1px solid rgba(74,74,106,0.4)',
  borderBottom: 'none',
  color: '#aaaaaa',
  background: 'rgba(26,26,46,0.6)',
  transition: 'all 0.2s',
  marginLeft: '4px',
  flexShrink: 0,
};

const addTabBtnHover = {
  ...addTabBtn,
  color: '#4ADE80',
  borderColor: '#4ADE80',
  background: 'rgba(74,222,128,0.1)',
};

const addTabBtnDisabled = {
  ...addTabBtn,
  color: '#444',
  cursor: 'not-allowed',
  opacity: 0.5,
};

// Simple table picker overlay
const pickerOverlayStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 800,
  background: 'rgba(0,0,0,0.6)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const pickerPanelStyle = {
  background: 'linear-gradient(135deg, rgba(14,14,36,0.97), rgba(26,16,46,0.97))',
  border: '1px solid rgba(74,74,106,0.5)',
  borderRadius: '14px',
  padding: '20px 24px',
  minWidth: '300px',
  maxHeight: '400px',
  overflowY: 'auto',
  color: '#CCC',
  boxShadow: '0 8px 40px rgba(0,0,0,0.6)',
};

// R2 (TABLEUI-14) — a table-list row in either shape (the server's
// getTableList: tableId / tableName / playerCount / maxSeats, C1 adds
// seatsTaken / kind; this picker used to read id / name / maxPlayers, so every
// row said "Table undefined" and joining sent no table id).
function pickerRow(t) {
  const id = t?.tableId ?? t?.id ?? null;
  const taken = Number(t?.seatsTaken ?? t?.playerCount ?? 0) || 0;
  const max = Number(t?.maxSeats ?? t?.maxPlayers ?? 9) || 9;
  return {
    id,
    name: (typeof t?.tableName === 'string' && t.tableName) || (typeof t?.name === 'string' && t.name) || 'Table',
    taken,
    max,
    minBuyIn: Number(t?.minBuyIn) > 0 ? Number(t.minBuyIn) : 0,
    joinable: !!id && taken < max && (t?.kind == null || t.kind === 'cash'),
  };
}

// The Options menu's "Open another table" (the tab bar itself shows only while
// 2+ seats are live) opens the picker through this window event.
export const OPEN_TABLE_PICKER_EVENT = 'poker:open-table-picker';

export default function MultiTableTabs() {
  const activeTables = useTableStore((s) => s.activeTables);
  const currentTableId = useTableStore((s) => s.currentTableId);
  // (2026-12-27: the table on screen names the street it shows)
  const shownPhase = useShownTableStore((s) => s.gameState?.phase);
  const switchActiveTable = useTableStore((s) => s.switchActiveTable);
  const leaveAdditionalTable = useTableStore((s) => s.leaveAdditionalTable);
  const joinAdditionalTable = useTableStore((s) => s.joinAdditionalTable);
  const tables = useTableStore((s) => s.tables);
  const requestTableList = useTableStore((s) => s.requestTableList);
  const playerName = useGameStore((s) => s.playerName);

  const [showPicker, setShowPicker] = useState(false);
  const [addBtnHover, setAddBtnHover] = useState(false);

  // R2 (TABLEUI-14) — tabs are the tables where this socket holds a LIVE seat
  // (a watched / moved-from / ended table is never a tab), and the bar shows
  // only while there are 2+ of them: one table needs no tabs (the HUD reclaims
  // the band — GameHUD's hud--tabs / hud--no-tabs).
  const liveIds = liveTableIds(activeTables);
  const tableCount = liveIds.length;
  const canAddMore = tableCount < MAX_TABLES;
  const showBar = tableCount >= 2;

  const handleOpenPicker = useCallback(() => {
    if (!canAddMore) return;
    requestTableList();
    setShowPicker(true);
  }, [canAddMore, requestTableList]);

  useEffect(() => {
    const open = () => handleOpenPicker();
    window.addEventListener(OPEN_TABLE_PICKER_EVENT, open);
    return () => window.removeEventListener(OPEN_TABLE_PICKER_EVENT, open);
  }, [handleOpenPicker]);

  const handleJoinTable = (row) => {
    if (!row || !row.joinable) return;
    joinAdditionalTable(row.id, playerName, row.minBuyIn);
    setShowPicker(false);
  };

  const pickerRows = (Array.isArray(tables) ? tables : [])
    .map(pickerRow)
    .filter((r) => r.joinable && !(activeTables && activeTables.has(r.id)));

  return (
    <>
      {showBar && (
      <div style={tabBarStyle} className={`multi-table-tabs-bar${cinematicEnabled ? ' app-tabs' : ''}`}>
        {liveIds.map((tableId) => {
          const tableData = activeTables.get(tableId);
          const isActive = tableId === currentTableId;
          const isYourTurn = tableData?.gameState?.activeSeatIndex === tableData?.gameState?.yourSeat
            && tableData?.gameState?.yourSeat >= 0;
          const tableName = tableData?.gameState?.tableName || 'Table';
          const phase = (isActive && tableData?.gameState ? shownPhase : tableData?.gameState?.phase) || '';

          return (
            <div
              key={tableId}
              style={isActive ? tabActiveStyle : tabStyle}
              className={appCls(`app-tab${isActive ? ' app-tab--active' : ''}${tableData?.extra ? '' : ' app-tab--noclose'}`)}
              onClick={() => switchActiveTable(tableId)}
            >
              <span className={appCls('app-tab__name')}>{tableName}</span>
              {phase && <span className={appCls('app-tab__phase')} style={{ color: '#555', fontSize: '0.65rem' }}>({phase})</span>}
              {isYourTurn && !isActive && <span className={appCls('app-tab__turn')} style={yourTurnBadge}>YOUR TURN</span>}
              {/* R2 — only an EXTRA table is closed here; the main seat is
                  left with Back to Lobby (which leaves every table). */}
              {tableData?.extra && (
                <button
                  style={closeBtn}
                  className={appCls('app-tab__close')}
                  onClick={(e) => { e.stopPropagation(); leaveAdditionalTable(tableId); }}
                  title="Leave this table"
                  aria-label={`Leave ${tableName}`}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}

        {/* Add table button */}
        <button
          style={!canAddMore ? addTabBtnDisabled : addBtnHover ? addTabBtnHover : addTabBtn}
          className={appCls('app-tab__add')}
          onMouseEnter={() => setAddBtnHover(true)}
          onMouseLeave={() => setAddBtnHover(false)}
          onClick={handleOpenPicker}
          title={canAddMore ? 'Open another table' : `Maximum ${MAX_TABLES} tables`}
          aria-label="Open another table"
          disabled={!canAddMore}
        >
          +
        </button>

        <span className={appCls('app-tab__count')} style={{ marginLeft: '8px', color: '#555', fontSize: '0.65rem', flexShrink: 0 }}>
          {tableCount}/{MAX_TABLES}
        </span>
      </div>
      )}

      {/* Table picker overlay */}
      {showPicker && (
        <div style={pickerOverlayStyle} onClick={() => setShowPicker(false)}>
          <div style={pickerPanelStyle} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: '1rem', fontWeight: 700, color: '#ffd24a', marginBottom: '12px', textAlign: 'center' }}>
              Join Another Table
            </div>
            {Array.isArray(tables) && tables.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {pickerRows.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => handleJoinTable(r)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        minHeight: '44px',
                        padding: '8px 12px',
                        background: 'rgba(30,30,60,0.6)',
                        border: '1px solid rgba(60,60,100,0.4)',
                        borderRadius: '8px',
                        color: '#CCC',
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{r.name}</span>
                      <span style={{ color: '#6A8AAA', fontSize: '0.7rem' }}>
                        {r.taken}/{r.max} players
                      </span>
                    </button>
                  ))}
                {pickerRows.length === 0 && (
                  <div style={{ color: '#6A6A8A', textAlign: 'center', padding: '16px', fontStyle: 'italic' }}>
                    No other tables available
                  </div>
                )}
              </div>
            ) : (
              <div style={{ color: '#6A6A8A', textAlign: 'center', padding: '16px', fontStyle: 'italic' }}>
                Loading tables...
              </div>
            )}
            <button
              onClick={() => setShowPicker(false)}
              style={{
                display: 'block',
                margin: '12px auto 0',
                padding: '6px 20px',
                border: '1px solid rgba(74,74,106,0.5)',
                borderRadius: '6px',
                background: 'rgba(26,26,46,0.6)',
                color: '#aaaaaa',
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
