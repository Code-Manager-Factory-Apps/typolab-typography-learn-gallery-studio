import { useFontFamily } from '../../shared/useFontFamily.js';
import React, { useRef, useState } from 'react';
import { LEVELS, isComplete, exportJSON, importJSON, removeBoard, reset, streak, useProgress } from '../../shared/storage.ts';
import { lessons } from '../learn/lessons.ts';
import './profile.css';

function BoardSample({ design }) {
  const family = useFontFamily(design.font, design.weight);
  return <span className="profile-board-sample" style={{ fontFamily: family, fontWeight: design.weight, fontSize: `clamp(20px, ${Math.min(design.size, 58)}px, 58px)`, letterSpacing: `${design.tracking}px`, lineHeight: design.leading, textAlign: design.align, textTransform: design.casing }}>{design.text || 'A specimen in progress'}</span>;
}

export default function Profile() {
  const progress = useProgress();
  const inputRef = useRef(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const completed = Object.values(progress.results).filter(isComplete).length;

  async function handleImport(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatus('Reading your archive…');
    try {
      await importJSON(file);
      setStatus(`Archive restored from ${file.name}.`);
    } catch (error) {
      setStatus(error instanceof Error ? `Import failed: ${error.message}` : 'Import failed. Your archive was not changed.');
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  function handleReset() {
    if (!window.confirm('Reset your progress and remove every saved board? This cannot be undone.')) return;
    try {
      reset();
      setStatus('Your local archive has been reset.');
    } catch (error) {
      setStatus(error instanceof Error ? `Reset failed: ${error.message}` : 'Reset failed.');
    }
  }

  function handleDelete(id, label) {
    if (!window.confirm(`Delete “${label || 'Untitled specimen'}” from your board?`)) return;
    try {
      removeBoard(id);
      setStatus('Specimen deleted.');
    } catch (error) {
      setStatus(error instanceof Error ? `Could not delete specimen: ${error.message}` : 'Could not delete specimen.');
    }
  }

  return (
    <section id="profile" aria-labelledby="profile-title">
      <header className="profile-header">
        <div><p className="kicker">Personal archive / No. 002</p><h1 id="profile-title">Your work,<br />in type.</h1></div>
        <div className="profile-summary"><span className="profile-summary-item"><b>{String(completed).padStart(2, '0')}</b><span>of 09 lessons<br />completed</span></span><span className="profile-summary-item"><b>{String(streak(progress)).padStart(2, '0')}</b><span>day<br />streak</span></span></div>
      </header>

      <div className="profile-levels">
        {LEVELS.map((level, index) => {
          const group = lessons.filter((lesson) => lesson.level === level);
          const levelDone = group.filter((lesson) => isComplete(progress.results[lesson.id])).length;
          return <section className="profile-level" key={level} aria-labelledby={`profile-level-${index}`}>
            <header><div><p className="kicker">Level {String(index + 1).padStart(2, '0')}</p><h2 id={`profile-level-${index}`}>{level}</h2></div><span className="profile-level-count">{levelDone} / {group.length} complete</span></header>
            <div className="profile-lessons">
              {group.map((lesson) => {
                const result = progress.results[lesson.id];
                return <a className="profile-lesson" href={`#learn/${lesson.id}`} key={lesson.id}>
                  <span className="profile-lesson-name"><span className="profile-mark" aria-hidden="true">{isComplete(result) ? '✓' : '↗'}</span><span>{lesson.title}</span></span>
                  {isComplete(result) ? <span className="profile-scores"><span>Drill <b>{result.drill}%</b></span><span>Quiz <b>{result.quiz}%</b></span></span> : <span className="profile-not-started">Start practice →</span>}
                </a>;
              })}
              {group.length === 0 && <p className="profile-empty">Lessons are on their way. <a href="#learn">Visit Learn →</a></p>}
            </div>
          </section>;
        })}
      </div>

      <section className="profile-board" aria-labelledby="profile-board-title">
        <header className="profile-section-head"><div><p className="kicker">Saved in this browser</p><h2 id="profile-board-title">Studio board</h2></div><span>{progress.boards.length} {progress.boards.length === 1 ? 'specimen' : 'specimens'}</span></header>
        {progress.boards.length ? <div className="profile-board-grid">{progress.boards.map(({ id, design }, index) => (
          <article className="profile-board-card" key={id}>
            <a className="profile-board-open" href={`#studio/${encodeURIComponent(id)}`} aria-label={`Open saved specimen ${index + 1} in Studio`}>
              <span className="profile-board-index">Specimen / {String(index + 1).padStart(2, '0')}</span>
              <BoardSample design={design} />
              <span className="profile-board-meta">{design.font} · {design.size}px</span>
            </a>
            <div className="profile-board-actions"><a href={`#studio/${encodeURIComponent(id)}`}>Open in Studio <span aria-hidden="true">↗</span></a><button type="button" onClick={() => handleDelete(id, design.text)}>Delete</button></div>
          </article>
        ))}</div> : <div className="profile-empty-board"><p>No saved specimens yet.</p><a href="#studio" className="btn">Make your first specimen <span aria-hidden="true">→</span></a></div>}
      </section>

      <section className="profile-backup" aria-labelledby="profile-backup-title">
        <div className="profile-backup-copy"><p className="kicker">Keep a copy / Bring it along</p><h2 id="profile-backup-title">Your archive<br />belongs to you.</h2><p>Export a backup file or restore one you saved earlier. Your practice stays in this browser until you move it.</p></div>
        <div className="profile-backup-actions"><button className="btn" type="button" onClick={() => { try { exportJSON(); setStatus('Progress backup downloaded.'); } catch (error) { setStatus(error instanceof Error ? `Export failed: ${error.message}` : 'Export failed.'); } }}>Download backup <span aria-hidden="true">↓</span></button><button type="button" className="profile-secondary-btn" onClick={() => inputRef.current?.click()} disabled={busy}>Import backup <span aria-hidden="true">↑</span></button><input ref={inputRef} className="profile-file-input" type="file" accept="application/json,.json" onChange={handleImport} aria-label="Choose a TypoLab progress backup file" /></div>
      </section>

      <footer className="profile-reset"><span>Start over with a clear page.</span><button type="button" onClick={handleReset}>Reset archive</button></footer>
      <p className="profile-status" role="status" aria-live="polite">{status}</p>
    </section>
  );
}
