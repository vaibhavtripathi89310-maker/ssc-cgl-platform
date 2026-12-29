import React, { useEffect, useRef, useState } from "react";
import { Flame, Play, TrendingUp, Lock, Check, Swords } from "lucide-react";
import logoImg from "./assets/logo.webp";
import "@fontsource-variable/anek-latin/wdth.css";
import "./student-home.css";

// ============================================================================
// STUDENT HOME — the first screen after signing in.
//
// Presentational only: every number comes from `home` (built from the
// student's real attempts and the published mocks — see buildStudentHome in
// App.jsx). Nothing here is a sample or placeholder figure; a section with no
// data behind it is simply not shown.
// ============================================================================

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Adds `is-in` the first time the element scrolls into view, so bars fill when
// they can be seen instead of before the student reaches them.
function useInView() {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    if (!("IntersectionObserver" in window)) {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setInView(true), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [inView]);
  return [ref, inView];
}

function useCountUp(value) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reducedMotion()) {
      setShown(value);
      return;
    }
    let raf;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / 1300);
      setShown(Math.round(value * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

function readTarget(key) {
  try {
    const n = Number(localStorage.getItem(key));
    return n >= 1 && n <= 100 ? n : null;
  } catch {
    return null;
  }
}

// The 100-bubble answer sheet. One bubble = 1% of the paper's marks, counted
// from the bottom-left up to 100 at the top-right. Filled bubbles are the
// student's best score; tapping a bubble sets a target (kept in this browser).
const ROWS = Array.from({ length: 10 }, (_, r) => 9 - r); // top row first
function BubbleSheet({ best, totalMarks, examLabel, examKey }) {
  const storageKey = `score-target:${examKey}`;
  const [target, setTarget] = useState(() => readTarget(storageKey));
  const gridRef = useRef(null);
  const count = useCountUp(best || 0);

  function saveTarget(n) {
    const next = Math.max(1, Math.min(100, n));
    setTarget(next);
    try {
      localStorage.setItem(storageKey, String(next));
    } catch {
      // Private browsing: the target just won't be remembered.
    }
  }

  function onKeyDown(e) {
    const step = { ArrowRight: 1, ArrowUp: 10, ArrowLeft: -1, ArrowDown: -10 }[e.key];
    if (!step) return;
    e.preventDefault();
    saveTarget((target || best || 50) + step);
  }

  // Bubbles near the pointer swell a little. Written straight to the DOM so
  // moving the mouse never re-renders the page.
  function onPointerMove(e) {
    if (e.pointerType !== "mouse" || reducedMotion()) return;
    gridRef.current.querySelectorAll("[data-n]").forEach((b) => {
      const r = b.getBoundingClientRect();
      const d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
      b.style.scale = d < 90 ? String(1 + (1 - d / 90) * 0.22) : "";
    });
  }
  function onPointerLeave() {
    gridRef.current.querySelectorAll("[data-n]").forEach((b) => (b.style.scale = ""));
  }

  // Before an exam is chosen there are no marks to convert to, only percent.
  const marks = (pct) => Math.round((pct / 100) * (totalMarks || 0));
  const gap = target && best !== null ? marks(target) - marks(best) : null;

  return (
    <div className="sh-sheet">
      <div className="sh-sheet-head">
        <div>
          <div className="sh-sheet-title">{!examLabel ? "Your score sheet" : best === null ? `${examLabel} score sheet` : `Best score in ${examLabel}`}</div>
          <div className="sh-sheet-sub">Each bubble is 1% of the marks</div>
        </div>
        {best !== null && <div className="sh-sheet-pct">{count}%</div>}
      </div>
      <div
        ref={gridRef}
        className="sh-grid"
        role="slider"
        tabIndex={0}
        aria-label={`Target score${examLabel ? ` for ${examLabel}` : ""}, in percent`}
        aria-valuemin={1}
        aria-valuemax={100}
        aria-valuenow={target || best || 1}
        aria-valuetext={target ? `${target} percent${totalMarks ? `, ${marks(target)} marks` : ""}` : "No target set"}
        onKeyDown={onKeyDown}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        onClick={(e) => {
          const n = Number(e.target.closest("[data-n]")?.dataset.n);
          if (n) saveTarget(n);
        }}
      >
        {ROWS.map((row) => (
          <div className="sh-row" key={row}>
            <span className="sh-tick" aria-hidden="true" />
            {Array.from({ length: 10 }, (_, c) => {
              const n = row * 10 + c + 1;
              const filled = best !== null && n <= best;
              return (
                <span
                  key={n}
                  data-n={n}
                  aria-hidden="true"
                  className={`sh-bubble${filled ? " is-filled" : ""}${n === target ? " is-target" : ""}${n === 100 ? " is-goal" : ""}`}
                  style={{ "--i": n }}
                >
                  {n}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p className="sh-sheet-note" aria-live="polite">
        {!target && (best === null ? "Your first mock fills these in. Tap a bubble to set your target." : "Tap a bubble to set your target score.")}
        {target && best === null && (totalMarks ? `Target ${target}%, which is ${marks(target)} of ${totalMarks} marks.` : `Target ${target}%.`)}
        {target && gap !== null && gap > 0 && `Target ${target}%. You need ${gap} more mark${gap === 1 ? "" : "s"} out of ${totalMarks}.`}
        {target && gap !== null && gap <= 0 && `You have reached your ${target}% target. Tap a higher bubble to raise it.`}
      </p>
    </div>
  );
}

function Trend({ points, examLabel }) {
  const [ref, inView] = useInView();
  return (
    <section className="sh-panel sh-trend" ref={ref}>
      <h2>Your last {points.length} {examLabel} tests</h2>
      <div className={`sh-bars${inView ? " is-in" : ""}`}>
        {points.map((p, i) => (
          <div className="sh-bar-col" key={p.id} title={p.title}>
            <span className="sh-bar-track">
              <span className="sh-bar-val">{p.pct}%</span>
              <span className={`sh-bar${i === points.length - 1 ? " is-last" : ""}`} style={{ "--h": `${Math.max(2, p.pct)}%`, "--i": i }} />
            </span>
            <span className="sh-bar-date">{p.date}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function WeakTopics({ topics, onPractice }) {
  const [ref, inView] = useInView();
  return (
    <section className="sh-panel" ref={ref}>
      <h2>Work on these topics</h2>
      <ul className={`sh-topics${inView ? " is-in" : ""}`}>
        {topics.map((t) => (
          <li key={t.topic}>
            <span className="sh-topic-name">{t.topic}</span>
            <span className="sh-topic-score">{t.correct} of {t.total} correct</span>
            <span className="sh-meter"><span style={{ "--w": `${Math.round(t.accuracy * 100)}%` }} /></span>
          </li>
        ))}
      </ul>
      <button className="sh-btn sh-btn-quiet" onClick={() => onPractice(topics.map((t) => t.topic))}>
        Practice {topics.length === 1 ? "this topic" : "these topics"}
      </button>
    </section>
  );
}

function ExamPaper({ paper, onOpen, featured }) {
  const [ref, inView] = useInView();
  const left = paper.count - paper.done;
  return (
    <button ref={ref} className={`sh-paper${featured ? " is-featured" : ""}`} disabled={paper.count === 0} onClick={() => onOpen(paper.key)}>
      <span className="sh-paper-name">{featured ? paper.name : paper.fullName}</span>
      <span className="sh-paper-facts">
        <span>{paper.questions} questions</span>
        <span>{paper.minutes} min</span>
        <span>{paper.marks} marks</span>
      </span>
      {paper.count === 0 ? (
        <span className="sh-paper-soon">Coming soon</span>
      ) : (
        <>
          {paper.done > 0 && (
            <span className={`sh-meter${inView ? " is-in" : ""}`}><span style={{ "--w": `${(paper.done / paper.count) * 100}%` }} /></span>
          )}
          <span className="sh-paper-count">
            {paper.done === 0
              ? `${paper.count} test${paper.count === 1 ? "" : "s"} to take`
              : left === 0
              ? `All ${paper.count} taken`
              : `${paper.done} taken, ${left} left`}
          </span>
        </>
      )}
    </button>
  );
}

export default function StudentHome({ home, username, notificationToggle, onStartMock, onPickExam, onOpenExam, onOpenProgress, onPractice, onChallenge }) {
  const { next, last, best, focus, streak, trend, weakTopics, exams, comingSoon, latest, freeLeft } = home;
  const main = focus && exams.find((e) => e.key === focus.examKey);
  const others = exams.filter((e) => e !== main);

  return (
    <div className="sh">
      <div className="sh-hero">
        <header className="sh-top">
          <img src={logoImg} alt="100 Percentiler" className="sh-logo" />
          <div className="sh-top-actions">
            {streak > 0 && (
              <span className="sh-streak">
                <Flame size={16} aria-hidden="true" /> <span>{streak}-day<span className="sh-streak-word"> streak</span></span>
              </span>
            )}
            <button className="sh-top-btn" onClick={onOpenProgress}>
              <TrendingUp size={16} aria-hidden="true" /> My progress
            </button>
          </div>
        </header>

        <div className="sh-hero-body">
          <div className="sh-intro">
            {username && <p className="sh-hello">Hi, {username}</p>}
            <h1>
              {!focus
                ? "Which exam are you preparing for?"
                : !last
                ? `Your first ${focus.examLabel} mock will show where you stand.`
                : `You scored ${last.score} out of ${last.total}. Now beat it.`}
            </h1>
            <p className="sh-lead">
              {!focus
                ? "Pick one to see its mocks, your scores and what to work on. You can switch any time."
                : !last
                ? "Real exam timing and marking, then a full review of every question you got wrong."
                : `That was ${last.title}, ${last.date}. ${last.correct} right, ${last.incorrect} wrong, ${last.skipped} skipped.`}
            </p>
            {exams.length > 1 && (
              <div className={`sh-picker${focus ? "" : " is-asking"}`} role="group" aria-label="Your exam">
                {exams.map((e) => (
                  <button key={e.key} aria-pressed={focus?.examKey === e.key} onClick={() => onPickExam(e.key)}>
                    {e.label}
                  </button>
                ))}
              </div>
            )}
            {next && (
              <div className="sh-next">
                <button className="sh-btn sh-btn-main" onClick={() => onStartMock(next.mock)}>
                  <Play size={18} fill="currentColor" aria-hidden="true" /> {next.retake ? "Take it again" : last ? "Start your next mock" : "Start this mock"}
                </button>
                <div className="sh-next-meta">
                  <strong>{next.title}</strong>
                  <span>{next.questions} questions in {next.minutes} minutes</span>
                </div>
              </div>
            )}
            {freeLeft !== null && (
              <p className="sh-free">
                <Lock size={14} aria-hidden="true" />
                {freeLeft > 0
                  ? `${freeLeft} free mock${freeLeft === 1 ? "" : "s"} left. After that, add your phone number to unlock the rest.`
                  : "Add your phone number on your next new mock to unlock the rest."}
              </p>
            )}
            <div className="sh-notify">{notificationToggle}</div>
          </div>
          <BubbleSheet key={focus?.key || "none"} best={best} totalMarks={focus?.marks} examLabel={focus?.label} examKey={focus?.key || "any"} />
        </div>
      </div>

      <main className="sh-main">
        {(trend.length > 1 || weakTopics.length > 0) && (
          <div className={`sh-split${trend.length > 1 && weakTopics.length > 0 ? "" : " is-single"}`}>
            {trend.length > 1 && <Trend key={focus.key} points={trend} examLabel={focus.examLabel} />}
            {weakTopics.length > 0 && <WeakTopics key={focus.key} topics={weakTopics} onPractice={onPractice} />}
          </div>
        )}

        <section className="sh-section">
          <h2>All exams</h2>
          <div className={`sh-exams${main ? "" : " is-equal"}`}>
            {main && (
              <div className="sh-exam-main" key={main.key}>
                <h3>{main.label}</h3>
                <div className="sh-exam-main-papers">
                  {main.papers.map((p) => (
                    <ExamPaper key={p.key} paper={p} onOpen={onOpenExam} featured />
                  ))}
                </div>
              </div>
            )}
            {others.length > 0 && (
              <div className="sh-exam-list">
                {others.flatMap((e) => e.papers).map((p) => (
                  <ExamPaper key={p.key} paper={p} onOpen={onOpenExam} />
                ))}
              </div>
            )}
          </div>
          {comingSoon.length > 0 && <p className="sh-soon">Coming soon: {comingSoon.join(", ")}</p>}
        </section>

        {latest.length > 0 && (
          <section className="sh-section">
            <h2>Newest mocks</h2>
            <ul className="sh-latest">
              {latest.map((m) => (
                <li key={m.id}>
                  <button onClick={() => onStartMock(m.mock)}>
                    <span className="sh-latest-title">{m.title}</span>
                    <span className="sh-latest-exam">{m.kind}</span>
                    <span className="sh-latest-size">{m.questions} questions, {m.minutes} min</span>
                    <span className={`sh-latest-state${m.done ? " is-done" : ""}`}>
                      {m.done ? <><Check size={15} aria-hidden="true" /> Taken</> : "Start"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {next && (
          <section className="sh-duel">
            <div>
              <h2>Challenge a friend</h2>
              <p>Take a mock and send them the link. You both see every answer side by side, and how long each one took.</p>
            </div>
            <button className="sh-btn sh-btn-light" onClick={onChallenge}>
              <Swords size={18} aria-hidden="true" /> Pick a mock
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
