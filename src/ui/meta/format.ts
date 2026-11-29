/** "1 Ember", "12 Embers". */
export function embersText(n: number): string {
  return `${n} ${n === 1 ? 'Ember' : 'Embers'}`;
}
