import { canStudy, chooseLevel } from '../../shared/levels.js';
import React, { useEffect, useState } from 'react';
import { lessons } from './lessons.ts';
import { requestUpgrade } from '../../shared/entitlements.ts';
import { LEVELS, finish, isComplete, useProgress } from '../../shared/storage.ts';
import './learn.css';

function Specimen({ variant }) {
  if (!variant.supportStyle) return <span className="drill-sample" style={variant.style}>{variant.sample}</span>;
  const [title, support] = variant.sample.split('\n');
  return <span className="drill-sample drill-pair">
    <span style={variant.style}>{title}</span>
    <span style={variant.supportStyle}>{support}</span>
  </span>;
}

export default function Learn({ id }) {
  const progress = useProgress();
  const [selected, setSelected] = useState(null);
  const [stage, setStage] = useState('drill');
  const [wrongCount, setWrongCount] = useState(0);
  const [drillScore, setDrillScore] = useState(null);
  const [quizScore, setQuizScore] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [persistenceError, setPersistenceError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSelected(null);
    setStage('drill');
    setWrongCount(0);
    setDrillScore(null);
    setQuizScore(null);
    setFeedback('');
    setPersistenceError('');
    setSaved(false);
  }, [id]);

  const lesson = id ? lessons.find((item) => item.id === id) : null;
  const listLevel = LEVELS.find((level) => id === level.toLowerCase());
  const requestedLevel = listLevel || progress.level;
  const activeLevel = canStudy(requestedLevel) ? requestedLevel : LEVELS[0];
  const levelLessons = lessons.filter((item) => item.level === activeLevel);

  function switchLevel(level) {
    if (chooseLevel(level, setPersistenceError) && id) window.location.hash = '#learn';
  }

  function persistResults(drill, quiz) {
    try {
      finish(lesson.id, drill, quiz);
      setSaved(true);
      setPersistenceError('');
    } catch (error) {
      setSaved(false);
      setPersistenceError(error instanceof Error ? error.message : 'Progress could not be saved.');
    }
  }

  function checkDrill() {
    if (selected === null) return;
    if (selected !== lesson.drill.answer) {
      setWrongCount((value) => value + 1);
      setFeedback('Not quite. Compare the specimens, then choose again. You can retry this drill.');
      return;
    }
    const score = wrongCount === 0 ? 100 : 50;
    setDrillScore(score);
    setSelected(null);
    setWrongCount(0);
    setStage('quiz');
    setFeedback('');
  }

  function submitQuiz() {
    if (selected === null) return;
    if (selected !== lesson.quiz.answer) {
      setWrongCount((value) => value + 1);
      setFeedback('That answer needs another look. Review the explanation and try once more.');
      return;
    }
    const score = wrongCount === 0 ? 100 : 50;
    setQuizScore(score);
    const finalDrill = drillScore ?? 0;
    setSelected(null);
    setStage('complete');
    setFeedback(lesson.quiz.why);
    persistResults(finalDrill, score);
  }

  function retrySave() {
    if (drillScore !== null && quizScore !== null) persistResults(drillScore, quizScore);
  }

  if (!lesson) {
    return (
      <section id="learn" className="learn-view">
        <header className="learn-masthead">
          <p className="kicker">LEARN / FIELD NOTES</p>
          <h1>Build an eye<br />for type.</h1>
          <p className="learn-intro">Nine short lessons. Look closely, make a choice, and learn what the details do.</p>
        </header>
        <div className="learn-levelbar">
          <span className="kicker">YOUR LEVEL</span>
          <div className="learn-levels" role="group" aria-label="Choose lesson level">
            {LEVELS.map((level) => <button key={level} type="button" className="chip" aria-pressed={activeLevel === level} onClick={() => switchLevel(level)}>{level}</button>)}
          </div>
        </div>
        {persistenceError && <p className="learn-error" role="alert">{persistenceError}</p>}
        {id && !listLevel && <p className="learn-error" role="status">That lesson link was not found. Choose a lesson from this level.</p>}
        <div className="learn-list" aria-label={`${activeLevel} lessons`}>
          {levelLessons.map((item, index) => {
            const result = progress.results[item.id];
            const complete = isComplete(result);
            return <a className="learn-row" href={`#learn/${item.id}`} key={item.id}>
              <span className={`learn-number${complete ? ' is-done' : ''}`} aria-label={complete ? `Lesson ${index + 1}, complete` : `Lesson ${index + 1}`}>{complete ? '✓' : String(index + 1).padStart(2, '0')}</span>
              <span className="learn-row-title">{item.title}<small>{complete ? `Drill ${result.drill} · Quiz ${result.quiz}` : 'Read · practice · check'}</small></span>
              <span className="learn-arrow" aria-hidden="true">↗</span>
            </a>;
          })}
        </div>
      </section>
    );
  }

  if (!canStudy(lesson.level)) {
    return <section id="learn" className="learn-view">
      <a href="#learn">← All available lessons</a>
      <h1>Expert lessons</h1>
      <button type="button" className="btn" onClick={requestUpgrade}>View upgrade options</button>
    </section>;
  }

  const listHref = `#learn/${lesson.level.toLowerCase()}`;
  const result = progress.results[lesson.id];
  return (
    <section id="learn" className="learn-view">
      <header className="lesson-head">
        <a href={listHref} className="lesson-back">← All {lesson.level} lessons</a>
        <p className="kicker">{lesson.level.toUpperCase()} / {String(lessons.filter((item) => item.level === lesson.level).findIndex((item) => item.id === lesson.id) + 1).padStart(2, '0')}</p>
        <h1>{lesson.title}</h1>
        <p className="lesson-body">{lesson.body}</p>
      </header>

      <div className="lesson-work">
        <div className="lesson-progressline"><span className={stage === 'drill' ? 'active' : ''}>01 / Drill</span><i /><span className={stage !== 'drill' ? 'active' : ''}>02 / Quiz</span><i /><span className={stage === 'complete' ? 'active' : ''}>03 / Filed</span></div>

        {stage === 'drill' && <article className="lesson-card" aria-labelledby="drill-title">
          <p className="kicker">INTERACTIVE DRILL</p><h2 id="drill-title">{lesson.drill.prompt}</h2>
          <div className="drill-options" data-lesson={lesson.id} role="radiogroup" aria-label="Choose a specimen">
            {lesson.drill.variants.map((variant, index) => <button type="button" role="radio" aria-checked={selected === index} className={`drill-option${selected === index ? ' selected' : ''}`} key={`${lesson.id}-variant-${index}`} onClick={() => { setSelected(index); setFeedback(''); }}>
              <Specimen variant={variant} /><span className="drill-label"><span>{variant.label}</span><span className="radio-mark" aria-hidden="true" /></span>
            </button>)}
          </div>
          {feedback && <p className="lesson-feedback" role="status">{feedback}</p>}
          <button type="button" className="btn" disabled={selected === null} onClick={checkDrill}>Check drill</button>
        </article>}

        {stage === 'quiz' && <article className="lesson-card" aria-labelledby="quiz-title">
          <p className="kicker">QUICK CHECK / {drillScore} POINTS</p><h2 id="quiz-title">{lesson.quiz.prompt}</h2>
          <div className="quiz-options" role="radiogroup" aria-label="Choose an answer">
            {lesson.quiz.options.map((option, index) => <button type="button" role="radio" aria-checked={selected === index} className={`quiz-option${selected === index ? ' selected' : ''}`} key={`${lesson.id}-answer-${index}`} onClick={() => { setSelected(index); setFeedback(''); }}><span className="quiz-index">{String.fromCharCode(65 + index)}</span><span>{option}</span><span className="radio-mark" aria-hidden="true" /></button>)}
          </div>
          {feedback && <p className="lesson-feedback" role="status">{feedback}</p>}
          <button type="button" className="btn" disabled={selected === null} onClick={submitQuiz}>Submit answer</button>
        </article>}

        {stage === 'complete' && <article className="lesson-card lesson-result" aria-live="polite">
          <p className="kicker">LESSON COMPLETE</p><h2>Good eye. Keep going.</h2>
          <p className="lesson-feedback">{lesson.drill.why}</p>
          <p className="lesson-feedback">{feedback}</p>
          <div className="score-pair"><div><span>DRILL</span><strong>{drillScore}<small> / 100</small></strong></div><div><span>QUIZ</span><strong>{quizScore}<small> / 100</small></strong></div></div>
          {persistenceError ? <p className="learn-error" role="alert">{persistenceError} <button type="button" className="text-button" onClick={retrySave}>Retry saving</button></p> : <p className="save-note">{saved ? 'Progress saved on this device.' : 'Saving progress…'}</p>}
          {result && <p className="save-note">Best saved scores · Drill {result.drill} / Quiz {result.quiz}</p>}
          <a className="btn" href={listHref}>Back to lessons</a>
        </article>}
      </div>
    </section>
  );
}
