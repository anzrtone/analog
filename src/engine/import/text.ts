// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
// Past workouts typed in by hand, the way you'd copy them out of a paper log:
//
//   2024-03-04 6:30 pm - 7:40 pm Push A
//   Bench Press: 80x5, 80x5, 85x3 @9
//   Squat: 100x5x3
//   Pull-up: x8, x8, x6
//   Plank: 60s, 45s
//   Note: felt strong
//
// A line that starts with a date opens a workout (time and name optional). Each line after it is "Exercise: sets".
import { toGrams } from '../math/units';
import { parseTimeOfDay } from '../timer/session';
import type { SetType } from '../setTypes';
import type { WeightUnit } from '../types';
import type { ImportedSet, ImportedWorkout, ImportResult } from './normalize';

/** With no time on the date line, the workout is put at 6 pm. */
export const DEFAULT_START_MIN = 18 * 60;
/** With no end time, it's an hour long. */
export const DEFAULT_LENGTH_MS = 3600_000;
/** One token like 80x5x20 is as many sets as anyone does of one thing. */
const MAX_REPEAT = 20;

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const TIME = String.raw`\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a|p)\b|\d{1,2}:\d{2}`;

/** "2024-03-04", "2024/3/4", "4 Mar 2024", "Mar 4, 2024" at the start of a line: the day (local midnight) and the rest. */
export function readDateLine(line: string): { day: number; rest: string } | null {
  const s = line.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d])(.*)$/);
  if (m) return valid(+m[1]!, +m[2]! - 1, +m[3]!, m[4]!);
  m = s.match(/^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})(?![\d])(.*)$/i);
  if (m && MONTHS[m[2]!.toLowerCase()] != null) return valid(+m[3]!, MONTHS[m[2]!.toLowerCase()]!, +m[1]!, m[4]!);
  m = s.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?![\d])(.*)$/i);
  if (m && MONTHS[m[1]!.toLowerCase()] != null) return valid(+m[3]!, MONTHS[m[1]!.toLowerCase()]!, +m[2]!, m[4]!);
  return null;
}

function valid(y: number, mo: number, d: number, rest: string): { day: number; rest: string } | null {
  const date = new Date(y, mo, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo || date.getDate() !== d) return null;
  return { day: date.getTime(), rest };
}

/** What follows the date: an optional "6:30 pm" or "18:30 - 19:40", then the workout's name. */
export function readHeaderRest(rest: string): { startMin: number | null; endMin: number | null; title: string } {
  let s = rest.trim().replace(/^[,·|–—-]\s*/, '');
  let startMin: number | null = null;
  let endMin: number | null = null;
  const m = s.match(new RegExp(String.raw`^(${TIME})(?:\s*(?:-|–|—|to)\s*(${TIME}))?(?=\s|$|[,·|])`, 'i'));
  if (m) {
    startMin = parseTimeOfDay(m[1]!);
    endMin = m[2] ? parseTimeOfDay(m[2]) : null;
    if (startMin != null) s = s.slice(m[0].length);
  }
  const title = s.trim().replace(/^[,·|:–—-]\s*/, '').trim();
  return { startMin, endMin, title };
}

/**
 * One set token: "80x5", "80 kg x 5", "185lb x 5 x 3" (three sets), "x8" or "8" (reps only), "60s", "1:30", "2 min",
 * "80x5 @8" (RPE), and a leading w / d / f for a warm-up, drop or failure set ("w40x10"). Null when it isn't a set.
 */
export function readSetToken(token: string, unit: WeightUnit): ImportedSet[] | null {
  let s = token.trim().toLowerCase();
  if (!s) return null;
  let type: SetType = 'working';
  const kind = s.match(/^([wdf])\s*(?=[\dx×*])/);
  if (kind) {
    type = kind[1] === 'w' ? 'warmup' : kind[1] === 'd' ? 'drop' : 'failure';
    s = s.slice(kind[0].length);
  }
  let rpe: number | null = null;
  const at = s.match(/\s*@\s*(\d+(?:[.,]\d)?)$/);
  if (at) {
    rpe = Number(at[1]!.replace(',', '.'));
    if (rpe > 10) return null;
    s = s.slice(0, at.index).trim();
  }
  const set = (p: Partial<ImportedSet>, times = 1): ImportedSet[] =>
    Array.from({ length: Math.min(Math.max(times, 1), MAX_REPEAT) }, () => ({ type, weightG: null, reps: null, rpe, timeMs: null, distanceM: null, note: null, ...p }));

  let m = s.match(/^(\d+(?:[.,]\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?)$/);
  if (m) return set({ timeMs: Math.round(Number(m[1]!.replace(',', '.')) * (m[2]!.startsWith('m') ? 60_000 : 1000)) });
  m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m && +m[2]! < 60) return set({ timeMs: (+m[1]! * 60 + +m[2]!) * 1000 });
  m = s.match(/^(?:(\d+(?:[.,]\d+)?)\s*(kgs?|lbs?)?\s*)?[x×*]\s*(\d+)(?:\s*(?:reps?)?\s*[x×*]\s*(\d+))?(?:\s*(?:sets?))?$/);
  if (m) {
    const w = m[1] != null ? Number(m[1].replace(',', '.')) : null;
    const u: WeightUnit = m[2]?.startsWith('lb') ? 'lb' : m[2]?.startsWith('kg') ? 'kg' : unit;
    return set({ weightG: w ? toGrams(w, u) : null, reps: +m[3]! }, m[4] ? +m[4] : 1);
  }
  m = s.match(/^(\d+)\s*(?:reps?)?$/);
  if (m) return set({ reps: +m[1]! });
  return null;
}

/** Read a typed-in log. Weights without a unit are in `unit`. Nothing dated after `now` is kept. */
export function parseWorkoutText(text: string, unit: WeightUnit, now = Date.now()): ImportResult {
  const workouts: ImportedWorkout[] = [];
  const warnings: string[] = [];
  const bad: number[] = [];
  let w: ImportedWorkout | null = null;
  let orphan = 0;
  let future = 0;
  // Lines under a future date go with it, quietly.
  let skipping = false;

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) return;
    const date = readDateLine(line);
    if (date) {
      const { startMin, endMin, title } = readHeaderRest(date.rest);
      const startedAt = date.day + (startMin ?? DEFAULT_START_MIN) * 60_000;
      let endedAt = startedAt + DEFAULT_LENGTH_MS;
      if (endMin != null) {
        endedAt = date.day + endMin * 60_000;
        if (endedAt <= startedAt) endedAt += 86400_000;
      }
      skipping = startedAt > now;
      if (skipping) {
        future++;
        w = null;
        return;
      }
      w = { title: title || 'Workout', startedAt, endedAt: Math.min(endedAt, now), notes: null, exercises: [] };
      workouts.push(w);
      return;
    }
    if (skipping) return;
    const colon = line.indexOf(':');
    const name = colon > 0 ? line.slice(0, colon).trim() : '';
    if (!name) return void bad.push(i + 1);
    if (!w) return void orphan++;
    const body = line.slice(colon + 1).trim();
    if (/^notes?$/i.test(name)) {
      w.notes = w.notes ? `${w.notes}\n${body}` : body || null;
      return;
    }
    const sets: ImportedSet[] = [];
    for (const token of body.split(/[,;]/)) {
      if (!token.trim()) continue;
      const read = readSetToken(token, unit);
      if (read) sets.push(...read);
      else bad.push(i + 1);
    }
    if (!sets.length) return;
    const last = w.exercises[w.exercises.length - 1];
    if (last && last.name.toLowerCase() === name.toLowerCase()) last.sets.push(...sets);
    else w.exercises.push({ name, notes: null, groupKey: null, sets });
  });

  const kept = workouts.filter((x) => x.exercises.length);
  if (workouts.length > kept.length) warnings.push(`Skipped ${workouts.length - kept.length} date${workouts.length - kept.length > 1 ? 's' : ''} with no sets under ${workouts.length - kept.length > 1 ? 'them' : 'it'}.`);
  if (future) warnings.push(`Skipped ${future} workout${future > 1 ? 's' : ''} dated in the future.`);
  if (orphan) warnings.push(`Skipped ${orphan} line${orphan > 1 ? 's' : ''} before the first date. Start each workout with a date line.`);
  const lines = [...new Set(bad)];
  if (lines.length) warnings.push(`Couldn’t read line${lines.length > 1 ? 's' : ''} ${lines.slice(0, 8).join(', ')}${lines.length > 8 ? '…' : ''}. Write sets like 80x5, x8, 60s.`);

  kept.sort((a, b) => a.startedAt - b.startedAt);
  const names = new Map<string, string>();
  for (const x of kept) for (const e of x.exercises) if (!names.has(e.name.toLowerCase())) names.set(e.name.toLowerCase(), e.name);
  // One spelling per exercise, so "bench press" and "Bench Press" are matched once.
  for (const x of kept) for (const e of x.exercises) e.name = names.get(e.name.toLowerCase())!;
  return { source: 'analog-text', workouts: kept, exerciseNames: [...names.values()].sort((a, b) => a.localeCompare(b)), warnings };
}
