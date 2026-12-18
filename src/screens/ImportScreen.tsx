// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
import { useEffect, useMemo, useRef } from 'react';
import { listExercises, type Exercise } from '@/db/exercises';
import { commitImport, type CommitSummary, type NameMapping } from '@/db/importer';
import { db } from '@/db/schema';
import { settings, useSettings } from '@/db/settings';
import { detectCsv, parseCsvExport } from '@/engine/import/csv';
import { parseWorkoutText } from '@/engine/import/text';
import { AUTO_MATCH, matchExercise } from '@/engine/import/mapping';
import type { ImportResult } from '@/engine/import/normalize';
import type { WeightUnit } from '@/engine/types';
import { useData } from '@/features/data';
import { navigate } from '@/features/nav';
import { picker } from '@/features/picker';
import { createStore } from '@/features/store';
import { ask } from '@/components/Dialog';
import { MarginNote, Pad, Screen, Section, Segmented, TextArea } from '@/components/ui';

/** The import in progress. It outlives this page while the exercise library is open to change a match. */
type Mode = 'file' | 'text';
const blank = { unit: null, result: null, mapping: {}, done: null, error: null, mode: 'file' as Mode, text: '' };
const session = createStore<{ unit: WeightUnit | null; result: ImportResult | null; mapping: NameMapping; done: CommitSummary | null; error: string | null; mode: Mode; text: string }>(blank);
const patch = (p: Partial<ReturnType<typeof session.get>>) => session.set((s) => ({ ...s, ...p }));

const EXAMPLE = `2024-03-04 Push A
Bench Press: 80x5, 80x5, 85x3
Overhead Press: 50x8x3
Dips: x12, x10

2024-03-06 6:30 pm - 7:30 pm Pull
Deadlift: w60x5, 140x5 @8
Pull-up: x8, x8, x6
Plank: 60s, 45s
Note: grip gave out`;

/** Typed in: everything you'd copy out of a paper log, read as you type. A pasted Strong or Hevy CSV works too. */
function readText(text: string, unit: WeightUnit): ImportResult {
  return detectCsv(text) === 'unknown' ? parseWorkoutText(text, unit) : parseCsvExport(text, unit);
}

/**
 * Strong / Hevy CSV → pick the file → check the exercise matches → import. Or type past workouts in by hand, many at
 * once, and go through the same matching. Safe to run twice.
 */
export function ImportScreen({ mode: opened }: { mode?: Mode }) {
  const s = useSettings();
  const { result, mapping, done, error, unit: chosen, mode, text } = session.use();
  const unit = chosen ?? s.unit;
  const library = useData((d) => listExercises(d, { includeHidden: true }), [], [] as Exercise[]);
  const names = new Map(library.map((e) => [e.id, e.name]));
  const file = useRef<HTMLInputElement>(null);

  // An exercise came back from the library for one of the names.
  const pick = picker.use();
  useEffect(() => {
    const [kind, name] = (pick.token ?? '').split('|');
    if (kind !== 'import' || !name || !pick.picked) return;
    const id = picker.take(pick.token!);
    if (id) patch({ mapping: { ...session.get().mapping, [name]: { exerciseId: id } } });
  }, [pick]);

  // Opened from History's "type in several": start on the text box, unless an import is already under way.
  useEffect(() => {
    if (opened && !session.get().result) patch({ mode: opened });
  }, [opened]);

  const preview = useMemo(() => (mode === 'text' && text.trim() ? readText(text, unit) : null), [mode, text, unit]);
  const previewSets = preview ? preview.workouts.reduce((a, w) => a + w.exercises.reduce((b, e) => b + e.sets.length, 0), 0) : 0;

  const match = (r: ImportResult) => {
    const lib = library.map((e) => ({ id: e.id, name: e.name, aliases: e.aliases }));
    const auto: NameMapping = {};
    for (const n of r.exerciseNames) {
      const best = matchExercise(n, lib, 1)[0];
      auto[n] = best && best.score >= AUTO_MATCH ? { exerciseId: best.id } : { create: true };
    }
    patch({ mapping: auto, result: r });
  };

  const read = async (f: File) => {
    patch({ error: null });
    const r = parseCsvExport(await f.text(), unit);
    if (!r.workouts.length) return patch({ error: r.warnings[0] ?? 'No workouts found in that file.' });
    match(r);
  };

  if (done) {
    return (
      <Screen
        title="Imported"
        backButton
        footer={
          <button
            type="button"
            className="btn-primary w-full"
            onClick={() => {
              session.set(blank);
              navigate({ name: 'history' });
            }}
          >
            See your history
          </button>
        }
      >
        <Pad className="flex flex-col gap-2">
          <p className="t-title-m">
            {done.workouts} workouts, {done.sets} sets.
          </p>
          {done.skippedDuplicates ? <p className="text-ink2">Skipped {done.skippedDuplicates} already imported.</p> : null}
          {done.createdExercises ? <p className="text-ink2">Created {done.createdExercises} custom exercises. Set their muscles in the library so they count toward volume.</p> : null}
          <MarginNote>Your matches are saved as aliases, so next time is automatic.</MarginNote>
        </Pad>
      </Screen>
    );
  }

  return (
    <Screen
      title="Import"
      backButton
      meta={mode === 'text' ? 'TYPE IT IN' : 'STRONG · HEVY · CSV'}
      footer={
        result ? (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => patch({ result: null, mapping: {} })}>
              Back
            </button>
            <button type="button" className="btn-primary flex-1" onClick={async () => patch({ done: await commitImport(db, result, mapping, settings().defaultGymId) })}>
              {`Import ${result.workouts.length} workout${result.workouts.length === 1 ? '' : 's'}`}
            </button>
          </div>
        ) : mode === 'text' ? (
          <button type="button" className="btn-primary w-full" disabled={!preview?.workouts.length} onClick={() => preview && match(preview)}>
            {preview?.workouts.length ? `Next: match exercises (${preview.workouts.length} workout${preview.workouts.length === 1 ? '' : 's'})` : 'Next: match exercises'}
          </button>
        ) : (
          <button type="button" className="btn-primary w-full" onClick={() => file.current?.click()}>
            Choose a CSV file
          </button>
        )
      }
    >
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) read(f).catch((err: Error) => patch({ error: `Couldn't read that file: ${err.message}` }));
        }}
      />
      {result ? null : (
        <Pad className="flex flex-col gap-2">
          <Segmented label="Where the workouts come from" value={mode} onChange={(v) => patch({ mode: v, error: null })} options={[{ value: 'file', label: 'From a file' }, { value: 'text', label: 'Type them in' }]} />
          {mode === 'file' ? (
            <>
              <p className="text-ink2">Export your history from Strong (Settings → Export data) or Hevy (Profile → Settings → Export data), then pick the file here. Nothing leaves your device.</p>
              <Segmented label="Weights in the file" value={unit} onChange={(v) => patch({ unit: v })} options={[{ value: 'kg', label: 'File is in kg' }, { value: 'lb', label: 'File is in lb' }]} />
              <MarginNote>Used when the file doesn&apos;t say. Hevy files always do.</MarginNote>
              {error ? <p className="text-red-text">{error}</p> : null}
            </>
          ) : (
            <>
              <p className="text-ink2">
                Write out past workouts, as many as you like. Start each one with its date (and a time and name if you want), then one line per exercise: the name, a colon, and the sets.
              </p>
              <TextArea
                label="Workouts"
                value={text}
                rows={12}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                placeholder={EXAMPLE}
                className="font-mono text-[13px] leading-relaxed"
                onChange={(e) => patch({ text: e.target.value })}
              />
              {text.trim() ? null : (
                <button type="button" className="btn-ghost btn-compact self-start" onClick={() => patch({ text: EXAMPLE })}>
                  Start from the example
                </button>
              )}
              <MarginNote>
                Sets: 80x5 (weight × reps), 80x5x3 (three sets of that), x8 (reps only), 60s or 1:30 (time), 80x5 @8 (RPE), w40x10 (warm-up), d or f for a drop or failure set. Add kg or lb to a weight to override the unit below. Lines starting with # are skipped.
              </MarginNote>
              <Segmented label="Weights without a unit" value={unit} onChange={(v) => patch({ unit: v })} options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]} />
              {preview ? (
                <p className="t-label text-ink2" aria-live="polite">
                  {preview.workouts.length ? `${preview.workouts.length} workout${preview.workouts.length === 1 ? '' : 's'}, ${previewSets} set${previewSets === 1 ? '' : 's'}, ${preview.exerciseNames.length} exercise${preview.exerciseNames.length === 1 ? '' : 's'}` : 'No workouts read yet. Start with a date line, like 2024-03-04 Push.'}
                </p>
              ) : null}
              {preview?.warnings.map((w) => (
                <p key={w} className="t-label text-yellow-text">
                  {w}
                </p>
              ))}
            </>
          )}
        </Pad>
      )}
      {result ? (
        <Section title={`MATCH ${result.exerciseNames.length} EXERCISES`}>
          {result.warnings.map((w) => (
            <Pad key={w}>
              <MarginNote>{w}</MarginNote>
            </Pad>
          ))}
          {result.exerciseNames.map((n) => {
            const m = mapping[n];
            const target = m && 'exerciseId' in m ? names.get(m.exerciseId) : null;
            const token = `import|${n}`;
            return (
              <div key={n} className="ruled-row">
                <button
                  type="button"
                  className="flex min-h-row min-w-0 flex-1 flex-col justify-center text-left"
                  aria-label={`${n}: ${target ?? 'create new'}`}
                  onClick={() => {
                    const choose = () => {
                      picker.open(token);
                      navigate({ name: 'exercises', picker: token });
                    };
                    if (target) return choose();
                    ask(`Where does “${n}” belong?`, 'Match it to an exercise already in the Analog library, or set it up as your own with its own muscles and equipment.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Pick from library', style: 'default', onPress: choose },
                      {
                        text: 'Make my own',
                        onPress: () => {
                          picker.open(token);
                          navigate({ name: 'exerciseEdit', prefill: n, picker: token });
                        },
                      },
                    ]);
                  }}
                >
                  <span className="truncate">{n}</span>
                  <span className={`t-hint truncate ${target ? 'text-ink2' : 'text-yellow-text'}`}>{target ? `→ ${target}` : '→ new custom exercise'}</span>
                </button>
                {target ? (
                  <button type="button" className="btn-ghost btn-compact" onClick={() => patch({ mapping: { ...mapping, [n]: { create: true } } })} aria-label={`Create ${n} as a new exercise`}>
                    New
                  </button>
                ) : null}
              </div>
            );
          })}
        </Section>
      ) : null}
    </Screen>
  );
}
