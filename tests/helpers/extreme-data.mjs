/** Extreme data for the layout tests: very long titles, many categories, milestones, weights, steps and a plan and trips with long names. */
export const EXTREME_DATA = `(() => {
      const long = 'Sehr langer Titel mit vielen Wörtern die umbrechen müssen ';
      const colors = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet'];
      const categories = Array.from({ length: 10 }, (_, i) => ({ id: 'c' + i, name: i ? 'Kategorie ' + i : 'Gesundheit und Sport und Wohlbefinden', color: colors[i % 9] }));
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
      const plus = (days) => new Date(Date.parse(today + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
      const ids = (n) => categories.slice(0, n).map((c) => c.id);
      const milestones = (n, base) => Array.from({ length: n }, (_, i) => ({ target: base - i * 2, days: 3 + i, streak: 0, lastQualifiedOn: null, reachedOn: i < 2 ? plus(-5 + i) : null }));
      const tasks = Array.from({ length: 6 }, (_, i) => ({ id: 't' + i, title: i % 2 ? 'A'.repeat(70) : long.repeat(3), notes: long.repeat(3), date: plus(i - 2), start: '', startTime: '', dueTime: '18:30', completedOn: null, important: true, categoryIds: ids(8) }));
      const routines = [{ id: 'r1', title: long.repeat(2), notes: long, every: 1, unit: 'days', weekdays: null, start: plus(-30), end: '', dueTime: '07:30', lastDone: null, completedOn: null,
        measurement: { target: 10000000, step: 500000, unit: 'Schritte pro Tag insgesamt', amount: 3500000, occurrence: today },
        milestones: [{ target: 2000, days: 0, streak: 0, lastQualifiedOn: null, reachedOn: plus(-3) }, { target: 5000, days: 0, streak: 0, lastQualifiedOn: null, reachedOn: null }], categoryIds: ids(6) }];
      const goals = [{ id: 'g1', title: long.repeat(3), notes: long, date: plus(100), start: '', startTime: '', dueTime: '', direction: 'decrease', target: 77, progress: 99.5, step: 0.5, unit: 'Kilogramm Körpergewicht', startValue: 120, milestones: milestones(12, 110), categoryIds: ids(8) },
        { id: 'g2', title: 'Wunschgewicht', date: '', start: '', startTime: '', dueTime: '', direction: 'decrease', target: 90, progress: 99.5, step: 1, unit: 'kg', startValue: 120, milestones: milestones(5, 110), categoryIds: [], fitnessSource: { type: 'bodyweight' } }];
      const weights = {}; const days = {}; let v = 199.95;
      for (let i = 0; i < 200; i++) { const d = plus(-199 + i); if (i % 7 === 3) continue; v += Math.sin(i / 20) * 0.6 - 0.1; weights[d] = Math.round(v * 100) / 100; days[d] = { alcohol: i % 5 === 0, sick: i > 120 && i < 130, trained: i % 3 === 0 ? 2 : 1 }; for (const k of Object.keys(days[d])) if (!days[d][k]) delete days[d][k]; }
      const exercise = (n, name) => ({ id: 'e' + n, name, sets: 12, reps: 100, unit: 'reps', weight: n % 2 ? 187.5 : 0, log: { [today]: 100 } });
      const plans = [{ id: 'p1', name: 'Mein allerlängster Trainingsplan mit sehr vielen Wörtern im Namen', days: [{ id: 'd1', name: 'Oberkörper Tag mit sehr langem Namen', weekdays: [1, 2, 3, 4, 5, 6, 7], exercises: [exercise(0, 'X'.repeat(50)), exercise(1, 'Schrägbankdrücken mit der Langhantel eng')] }] }];
      const workspace = JSON.parse(localStorage.getItem('daymile-workspace'));
      const steps = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [plus(-i), i % 3 === 2 ? 200000 : 99999 - i * 7]));
      const noteFolders = Array.from({ length: 12 }, (_, i) => ({ id: 'f' + i, name: i ? 'Ordner ' + i : 'W'.repeat(40) }));
      const points = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, title: i % 2 ? 'C'.repeat(200) : long, done: i % 3 === 0 }));
      const notes = Array.from({ length: 6 }, (_, i) => ({ id: 'n' + i, title: i % 3 === 2 ? '' : i % 2 ? 'N'.repeat(120) : long, text: i % 3 === 1 ? '' : 'T'.repeat(150) + '\\n' + long.repeat(40),
        items: i % 2 ? points(30) : [], folderId: 'f0', ...(i < 2 ? { pinned: true } : {}), changedAt: new Date().toISOString() }));
      workspace.content = { ...workspace.content, notes, noteFolders, categories, tasks, routines, goals, templates: [], fitness: { weights, steps, sessions: { [today]: ['d1'] }, days, plans } };
      workspace.revision += 5000;
      localStorage.setItem('daymile-workspace', JSON.stringify(workspace));
      const item = (i, title, quantity) => ({ id: 'i' + i + title.length, title, done: i % 2 === 0, ...(quantity ? { quantity } : {}) });
      const leg = (i) => ({ id: 'l' + i, mode: 'Mitfahrgelegenheit mit sehr langem Namen', from: long, to: 'W'.repeat(60), time: '23:10', duration: 1500, done: i === 0,
        stop: i === 0 ? { place: long, from: '23:55', duration: 600, done: false } : null });
      const journey = (date) => ({ date, meet: { place: long, time: '22:00', duration: 45, done: false }, legs: [leg(0), leg(1), leg(2)] });
      const trip = { id: 'trip1', destination: long.repeat(2), lodging: long, lodgingUrl: 'https://' + 'sehr-lange-adresse.example/'.repeat(5), address: long.repeat(2),
        checkin: plus(5), checkinTime: '15:00', checkout: plus(3), checkoutTime: '11:00', notes: long.repeat(10), outbound: journey(plus(5)), return: journey(plus(2)),
        todos: Array.from({ length: 4 }, (_, i) => item(i, i % 2 ? 'B'.repeat(80) : long.repeat(3))), shopping: [item(9, long)],
        packing: [{ id: 'k1', name: 'Kategorie mit einem sehr langen Namen der umbricht', items: Array.from({ length: 4 }, (_, i) => item(i, long.repeat(2), '12 Paar')) }, { id: 'k2', key: 'tech', name: 'Technik', items: [] }],
        changedAt: new Date().toISOString() };
      localStorage.setItem('daymile-trips', JSON.stringify({ revision: 5000, content: { id: 'trips', version: 1, trips: [trip, { ...trip, id: 'trip2', destination: 'Z'.repeat(80) }] } }));
    })();`;
