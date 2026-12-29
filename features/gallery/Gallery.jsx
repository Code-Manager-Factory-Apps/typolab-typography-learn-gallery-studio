import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkEntitlement, requestUpgrade } from '../../shared/entitlements.ts';
import { loadFont } from '../../shared/fonts.ts';
import { LEVELS } from '../../shared/storage.ts';
import { CONCEPTS, READING_RAIL, SPECIMENS } from './data.ts';
import './gallery.css';

const FALLBACK_STACK = '"Helvetica Neue", Helvetica, Arial, sans-serif';

function faceKey(fontId, weight) {
  return `${fontId}::${weight}`;
}

function collectFontPairs(specimens) {
  const map = new Map();
  for (const item of specimens) {
    map.set(faceKey(item.fontId, item.weight), { id: item.fontId, weight: item.weight });
    if (item.secondaryFontId && item.secondaryWeight) {
      map.set(faceKey(item.secondaryFontId, item.secondaryWeight), {
        id: item.secondaryFontId,
        weight: item.secondaryWeight,
      });
    }
  }
  return Array.from(map.entries());
}

const ALL_FONT_PAIRS = collectFontPairs(SPECIMENS);

function renderSpecimenArt(item, primaryFamily, secondaryFamily) {
  const { composition } = item;
  const primaryStyle = { fontFamily: primaryFamily, fontWeight: item.weight };
  const secondaryStyle = secondaryFamily
    ? { fontFamily: secondaryFamily, fontWeight: item.secondaryWeight ?? 400 }
    : undefined;

  switch (composition.kind) {
    case 'kerning-pair':
      return (
        <div className="gallery-art gallery-art-kerning" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <div className="gallery-kerning-word" aria-label={composition.headline}>
            <span>A</span>
            <span className="gallery-kern-tight">V</span>
            <span className="gallery-kern-tight">A</span>
            <span>TAR</span>
          </div>
          <div className="gallery-carets" aria-hidden="true">
            <span />
            <span />
          </div>
          {composition.subline && <p className="gallery-art-sub">{composition.subline}</p>}
        </div>
      );

    case 'caps-track':
      return (
        <div className="gallery-art gallery-art-caps" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <p className="gallery-caps-line">{composition.headline}</p>
          {composition.subline && <p className="gallery-art-sub">{composition.subline}</p>}
        </div>
      );

    case 'columns':
      return (
        <div className="gallery-art gallery-art-columns" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <p className="gallery-specimen-headline">{composition.headline}</p>
          <div className="gallery-mini-cols" aria-hidden="true">
            <span>01</span>
            <span>02</span>
            <span>03</span>
          </div>
          {composition.body && <p className="gallery-art-body">{composition.body}</p>}
        </div>
      );

    case 'baseline':
      return (
        <div className="gallery-art gallery-art-baseline" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <p className="gallery-specimen-headline">{composition.headline}</p>
          {composition.body && <p className="gallery-art-body">{composition.body}</p>}
        </div>
      );

    case 'contrast-glyph':
      return (
        <div className="gallery-art gallery-art-contrast" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <p className="gallery-giant-glyph">{composition.headline}</p>
          {composition.subline && <p className="gallery-art-sub">{composition.subline}</p>}
        </div>
      );

    case 'tabular':
      return (
        <div className="gallery-art gallery-art-tabular" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <div className="gallery-tabular-stack">
            <span className="gallery-tabular-lead">{composition.headline}</span>
            {composition.subline &&
              composition.subline.split('\n').map((line) => (
                <span key={line} className="gallery-tabular-row">
                  {line}
                </span>
              ))}
          </div>
        </div>
      );

    case 'hanging':
      return (
        <div className="gallery-art gallery-art-hanging" style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <blockquote className="gallery-hanging-quote">{composition.headline}</blockquote>
          {composition.body && <p className="gallery-art-body">{composition.body}</p>}
        </div>
      );

    case 'pairing-editorial':
    case 'pairing-technical':
      return (
        <div className="gallery-art gallery-art-pairing" style={primaryStyle}>
          <span className="gallery-art-kicker" style={secondaryStyle}>
            {composition.kicker}
          </span>
          <p className="gallery-specimen-headline">{composition.headline}</p>
          {composition.body && (
            <p className="gallery-art-body" style={secondaryStyle}>
              {composition.body}
            </p>
          )}
        </div>
      );

    default:
      return (
        <div className={`gallery-art gallery-art-${composition.kind}`} style={primaryStyle}>
          <span className="gallery-art-kicker">{composition.kicker}</span>
          <p className="gallery-specimen-headline">{composition.headline}</p>
          {composition.subline && <p className="gallery-art-sub">{composition.subline}</p>}
          {composition.body && <p className="gallery-art-body">{composition.body}</p>}
        </div>
      );
  }
}

export default function Gallery() {
  const [levelFilter, setLevelFilter] = useState('All');
  const [conceptFilter, setConceptFilter] = useState('All');
  const [faces, setFaces] = useState(() => {
    const initial = {};
    for (const [key] of ALL_FONT_PAIRS) {
      initial[key] = { status: 'loading' };
    }
    return initial;
  });

  const levelAllRef = useRef(null);
  const mountedRef = useRef(true);

  const loadPair = useCallback((key, id, weight) => {
    setFaces((prev) => ({
      ...prev,
      [key]: { status: 'loading' },
    }));

    loadFont(id, weight)
      .then((loaded) => {
        if (!mountedRef.current) return;
        setFaces((prev) => ({
          ...prev,
          [key]: { status: 'ready', family: loaded.family },
        }));
      })
      .catch((err) => {
        if (!mountedRef.current) return;
        setFaces((prev) => ({
          ...prev,
          [key]: {
            status: 'error',
            error: err instanceof Error ? err.message : 'Unable to load specimen face.',
          },
        }));
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    for (const [key, pair] of ALL_FONT_PAIRS) {
      loadPair(key, pair.id, pair.weight);
    }
    return () => {
      mountedRef.current = false;
    };
  }, [loadPair]);

  const hasAllAccess = checkEntitlement('gallery.all');
  const availableSpecimens = useMemo(
    () => (hasAllAccess ? SPECIMENS : SPECIMENS.slice(0, 3)),
    [hasAllAccess]
  );

  const filteredSpecimens = useMemo(() => {
    return availableSpecimens.filter((item) => {
      const levelOk = levelFilter === 'All' || item.level === levelFilter;
      const conceptOk = conceptFilter === 'All' || item.concept === conceptFilter;
      return levelOk && conceptOk;
    });
  }, [availableSpecimens, levelFilter, conceptFilter]);

  const isFiltered = levelFilter !== 'All' || conceptFilter !== 'All';

  const failedPairs = useMemo(
    () => ALL_FONT_PAIRS.filter(([key]) => faces[key]?.status === 'error'),
    [faces]
  );

  function clearFilters(restoreFocus = false) {
    setLevelFilter('All');
    setConceptFilter('All');
    if (restoreFocus && levelAllRef.current) {
      levelAllRef.current.focus();
    }
  }

  function retryAllFailed() {
    for (const [key, pair] of failedPairs) {
      loadPair(key, pair.id, pair.weight);
    }
  }

  const conceptLabelMap = useMemo(() => {
    const map = {};
    for (const c of CONCEPTS) {
      map[c.id] = c.label;
    }
    return map;
  }, []);

  return (
    <section id="gallery" aria-labelledby="gallery-title">
      <header className="gallery-masthead">
        <p className="kicker">GALLERY / CURATED SPECIMEN WALL</p>
        <h1 id="gallery-title">
          Type in use,
          <br />
          closely read.
        </h1>
        <p className="gallery-deck">
          Twelve live specimens set in open-licensed faces. Filter by concept or level to study what each typographic decision does.
        </p>
      </header>

      <div className="gallery-controls" aria-label="Filter specimens">
        <div className="gallery-filter-row">
          <div className="gallery-filter-group">
            <span className="kicker" id="gallery-level-label">
              Level
            </span>
            <div className="gallery-chips" role="group" aria-labelledby="gallery-level-label">
              <button
                ref={levelAllRef}
                type="button"
                className="chip"
                aria-pressed={levelFilter === 'All'}
                onClick={() => setLevelFilter('All')}
              >
                All
              </button>
              {LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  className="chip"
                  aria-pressed={levelFilter === level}
                  onClick={() => setLevelFilter(level)}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="gallery-filter-group">
            <span className="kicker" id="gallery-concept-label">
              Concept
            </span>
            <div className="gallery-chips" role="group" aria-labelledby="gallery-concept-label">
              <button
                type="button"
                className="chip"
                aria-pressed={conceptFilter === 'All'}
                onClick={() => setConceptFilter('All')}
              >
                All
              </button>
              {CONCEPTS.map((concept) => (
                <button
                  key={concept.id}
                  type="button"
                  className="chip"
                  aria-pressed={conceptFilter === concept.id}
                  onClick={() => setConceptFilter(concept.id)}
                >
                  {concept.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="gallery-status-bar">
          <p className="gallery-count" aria-live="polite">
            Showing <strong>{filteredSpecimens.length}</strong> of {availableSpecimens.length} specimens
          </p>
          <div className="gallery-status-actions">
            {failedPairs.length > 0 && (
              <button type="button" className="gallery-text-btn" onClick={retryAllFailed}>
                Retry offline faces ({failedPairs.length})
              </button>
            )}
            <button
              type="button"
              className="gallery-clear-btn"
              disabled={!isFiltered}
              onClick={() => clearFilters(false)}
            >
              Clear filters
            </button>
          </div>
        </div>
      </div>

      {filteredSpecimens.length === 0 ? (
        <div className="gallery-empty" role="status">
          <p className="kicker">NO MATCHING SPECIMENS</p>
          <h2>No prints match both filters.</h2>
          <p>
            No specimen combines <strong>{levelFilter}</strong> with{' '}
            <strong>{conceptLabelMap[conceptFilter] ?? conceptFilter}</strong>. Clear the filters to return to the full wall.
          </p>
          <button type="button" className="btn" onClick={() => clearFilters(true)}>
            Clear filters
          </button>
        </div>
      ) : (
        <div className="gallery-wall" aria-label="Specimen prints">
          {filteredSpecimens.map((item) => {
            const pKey = faceKey(item.fontId, item.weight);
            const primaryFace = faces[pKey];
            const primaryFamily =
              primaryFace?.status === 'ready' && primaryFace.family
                ? `"${primaryFace.family}", ${FALLBACK_STACK}`
                : FALLBACK_STACK;

            let secondaryFamily;
            let secondaryFace;
            if (item.secondaryFontId && item.secondaryWeight) {
              const sKey = faceKey(item.secondaryFontId, item.secondaryWeight);
              secondaryFace = faces[sKey];
              secondaryFamily =
                secondaryFace?.status === 'ready' && secondaryFace.family
                  ? `"${secondaryFace.family}", ${FALLBACK_STACK}`
                  : FALLBACK_STACK;
            }

            const hasError =
              primaryFace?.status === 'error' || secondaryFace?.status === 'error';

            return (
              <article
                key={item.id}
                className={`gallery-print gallery-surface-${item.surface} gallery-span-${item.span}`}
              >
                <div className="gallery-print-head">
                  <span className="gallery-print-num">
                    {item.number} / {conceptLabelMap[item.concept]}
                  </span>
                  <span className="gallery-print-level">{item.level}</span>
                </div>

                {item.accentMark && <span className="gallery-accent-mark" aria-hidden="true" />}

                <div className="gallery-specimen-stage">
                  {renderSpecimenArt(item, primaryFamily, secondaryFamily)}
                </div>

                {hasError && (
                  <div className="gallery-face-warning" role="status">
                    <span>Specimen face unavailable offline — showing fallback.</span>
                    <button
                      type="button"
                      className="gallery-retry-btn"
                      onClick={() => {
                        if (primaryFace?.status === 'error') {
                          loadPair(pKey, item.fontId, item.weight);
                        }
                        if (
                          item.secondaryFontId &&
                          item.secondaryWeight &&
                          secondaryFace?.status === 'error'
                        ) {
                          loadPair(
                            faceKey(item.secondaryFontId, item.secondaryWeight),
                            item.secondaryFontId,
                            item.secondaryWeight
                          );
                        }
                      }}
                    >
                      Retry face
                    </button>
                  </div>
                )}

                <div className="gallery-print-body">
                  <div className="gallery-print-title-row">
                    <h2>{item.title}</h2>
                    <span className="gallery-print-meta">{item.composition.meta}</span>
                  </div>
                  <p className="gallery-print-why">{item.why}</p>
                </div>

                <footer className="gallery-print-foot">
                  <span className="gallery-font-label">
                    {item.secondaryFontId
                      ? `${item.fontId} + ${item.secondaryFontId}`
                      : item.fontId}
                  </span>
                  <a
                    className="gallery-credit-link"
                    href={item.creditUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {item.creditName} <span aria-hidden="true">↗</span>
                  </a>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {!hasAllAccess && (
        <div className="gallery-upgrade-banner">
          <div>
            <p className="kicker">FULL SPECIMEN ARCHIVE</p>
            <p>Unlock all {SPECIMENS.length} live specimens and comparative studies.</p>
          </div>
          <button type="button" className="btn" onClick={() => requestUpgrade()}>
            Unlock full wall
          </button>
        </div>
      )}

      <aside className="gallery-reading-rail" aria-labelledby="reading-rail-title">
        <div className="gallery-rail-head">
          <p className="kicker">FURTHER READING / VERIFIED ARCHIVES</p>
          <h2 id="reading-rail-title">External specimen references</h2>
        </div>
        <ul className="gallery-rail-list">
          {READING_RAIL.map((entry) => (
            <li key={entry.id} className="gallery-rail-item">
              <span className="gallery-rail-source">{entry.source}</span>
              <a
                className="gallery-rail-link"
                href={entry.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {entry.title} <span aria-hidden="true">↗</span>
              </a>
              <p>{entry.note}</p>
            </li>
          ))}
        </ul>
      </aside>
    </section>
  );
}

export { Gallery };
