// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
import { toGrams } from '../math/units';
import { parseWorkoutText, readDateLine, readHeaderRest, readSetToken } from './text';

const NOW = new Date(2026, 11, 18, 12, 0).getTime();

describe('typed-in workouts', () => {
  it('reads date lines in the common forms, and only real dates', () => {
    expect(readDateLine('2024-03-04 Push')).toEqual({ day: new Date(2024, 2, 4).getTime(), rest: ' Push' });
    expect(readDateLine('2024/3/4')?.day).toBe(new Date(2024, 2, 4).getTime());
    expect(readDateLine('4 Mar 2024 legs')?.day).toBe(new Date(2024, 2, 4).getTime());
    expect(readDateLine('March 4, 2024')?.day).toBe(new Date(2024, 2, 4).getTime());
    expect(readDateLine('2024-02-30')).toBeNull();
    expect(readDateLine('Bench Press: 80x5')).toBeNull();
  });

  it('reads an optional time span and the name after the date', () => {
    expect(readHeaderRest(' 6:30 pm - 7:40 pm Push A')).toEqual({ startMin: 18 * 60 + 30, endMin: 19 * 60 + 40, title: 'Push A' });
    expect(readHeaderRest(' 18:00 Legs')).toEqual({ startMin: 18 * 60, endMin: null, title: 'Legs' });
    expect(readHeaderRest(' 5x5 Day')).toEqual({ startMin: null, endMin: null, title: '5x5 Day' });
    expect(readHeaderRest('')).toEqual({ startMin: null, endMin: null, title: '' });
  });

  it('reads each kind of set', () => {
    expect(readSetToken('80x5', 'kg')).toEqual([expect.objectContaining({ type: 'working', weightG: 80000, reps: 5 })]);
    expect(readSetToken('185 lb x 5 x 3', 'kg')).toHaveLength(3);
    expect(readSetToken('185lbx5', 'kg')![0]!.weightG).toBe(toGrams(185, 'lb'));
    expect(readSetToken('100 × 5', 'lb')![0]!.weightG).toBe(toGrams(100, 'lb'));
    expect(readSetToken('x8', 'kg')).toEqual([expect.objectContaining({ weightG: null, reps: 8 })]);
    expect(readSetToken('12', 'kg')).toEqual([expect.objectContaining({ reps: 12 })]);
    expect(readSetToken('60s', 'kg')).toEqual([expect.objectContaining({ timeMs: 60000, reps: null })]);
    expect(readSetToken('1:30', 'kg')![0]!.timeMs).toBe(90000);
    expect(readSetToken('2 min', 'kg')![0]!.timeMs).toBe(120000);
    expect(readSetToken('80x5 @8.5', 'kg')![0]).toMatchObject({ reps: 5, rpe: 8.5 });
    expect(readSetToken('w40x10', 'kg')![0]!.type).toBe('warmup');
    expect(readSetToken('d60x8', 'kg')![0]!.type).toBe('drop');
    expect(readSetToken('f70x10', 'kg')![0]!.type).toBe('failure');
    expect(readSetToken('80x5x99', 'kg')).toHaveLength(20);
    expect(readSetToken('heavy', 'kg')).toBeNull();
    expect(readSetToken('80x5 @12', 'kg')).toBeNull();
  });

  it('turns a typed log into workouts with matched-once exercise names', () => {
    const r = parseWorkoutText(
      `# my old notebook
2024-03-04 Push A
Bench Press: 80x5, 80x5, 85x3
bench press: 60x10
Dips: x12

2024-03-06 6:30 pm - 7:30 pm Pull
Pull-up: x8; x8
Plank: 60s
Note: grip gave out`,
      'kg',
      NOW,
    );
    expect(r.source).toBe('analog-text');
    expect(r.warnings).toEqual([]);
    expect(r.workouts).toHaveLength(2);
    const [push, pull] = r.workouts;
    expect(push).toMatchObject({ title: 'Push A', startedAt: new Date(2024, 2, 4, 18, 0).getTime(), endedAt: new Date(2024, 2, 4, 19, 0).getTime() });
    // Consecutive lines of the same exercise are one block, whatever the case.
    expect(push!.exercises.map((e) => [e.name, e.sets.length])).toEqual([
      ['Bench Press', 4],
      ['Dips', 1],
    ]);
    expect(pull).toMatchObject({ title: 'Pull', startedAt: new Date(2024, 2, 6, 18, 30).getTime(), endedAt: new Date(2024, 2, 6, 19, 30).getTime(), notes: 'grip gave out' });
    expect(r.exerciseNames).toEqual(['Bench Press', 'Dips', 'Plank', 'Pull-up']);
  });

  it('says what it skipped: lines before a date, unreadable sets, empty and future dates', () => {
    const r = parseWorkoutText(
      `Squat: 100x5
2024-03-04
Squat: 100x5, heavy
just words
2024-03-05 Rest day
2027-01-01 Future
Squat: 100x5`,
      'kg',
      NOW,
    );
    expect(r.workouts).toHaveLength(1);
    expect(r.workouts[0]!.title).toBe('Workout');
    expect(r.workouts[0]!.exercises[0]!.sets).toHaveLength(1);
    expect(r.warnings.join(' ')).toMatch(/1 date with no sets/);
    expect(r.warnings.join(' ')).toMatch(/1 workout dated in the future/);
    expect(r.warnings.join(' ')).toMatch(/1 line before the first date/);
    expect(r.warnings.join(' ')).toMatch(/lines 3, 4\./);
  });

  it('runs past midnight when the end reads earlier than the start', () => {
    const r = parseWorkoutText('2024-03-04 11:30 pm - 12:30 am Late\nSquat: 100x5', 'kg', NOW);
    expect(r.workouts[0]!.endedAt! - r.workouts[0]!.startedAt).toBe(3600_000);
  });
});
