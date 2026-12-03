// The app's TypeScript lib predates Object.hasOwn.
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
// Each row is an absolute write, so any subset of a suggestion is itself a valid change.
export function withRows(rhythm, rows) {
    const next = structuredClone(rhythm);
    for (const row of rows) {
        if (row.kind === 'base') {
            next.smart.baseLevel = row.baseLevel;
            continue;
        }
        if (row.kind === 'on')
            next.night.power.onTemperature = row.temperatureF;
        else
            next.night.temperatures[row.time] = row.temperatureF;
        if (row.thenBack)
            next.night.temperatures[row.thenBack.time] = row.thenBack.temperatureF;
    }
    return next;
}
export function applySuggestion(side, rhythmId, rows) {
    if (!hasOwn(side.rhythms, rhythmId))
        return side;
    return { ...side, rhythms: { ...side.rhythms, [rhythmId]: withRows(side.rhythms[rhythmId], rows) } };
}
// Puts back what one automatic row replaced: before is the earlier base level, or the set point at row.time (null when none).
export function undoRow(rhythm, row, before) {
    const next = structuredClone(rhythm);
    if (row.kind === 'base') {
        if (before !== null)
            next.smart.baseLevel = before;
    }
    else if (row.kind === 'step') {
        if (before === null)
            delete next.night.temperatures[row.time];
        else
            next.night.temperatures[row.time] = before;
    }
    return next;
}
//# sourceMappingURL=rhythmRows.js.map