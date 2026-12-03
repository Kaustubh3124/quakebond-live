// Historical sequences used by the replay mode and the backtest (scripts/backtest.mjs).
// start: issue date of the re-issued book (eve of the sequence); focus: bond most exposed.
export const REPLAYS = [
  { id: 'gorkha', name: 'Gorkha, Nepal 2015 · M7.8', start: '2015-04-18', end: '2015-08-01', focus: 'PAT' },
  { id: 'bhuj', name: 'Bhuj, Gujarat 2001 · M7.7', start: '2001-01-20', end: '2001-05-01', focus: 'AMD' },
  { id: 'kashmir', name: 'Kashmir 2005 · M7.6', start: '2005-10-01', end: '2006-01-15', focus: 'SXR' },
  { id: 'sikkim', name: 'Sikkim 2011 · M6.9', start: '2011-09-10', end: '2011-12-15', focus: 'GTK' },
  { id: 'manipur', name: 'Manipur 2016 · M6.7', start: '2015-12-26', end: '2016-04-01', focus: 'IMF' },
  { id: 'assam', name: 'Sonitpur, Assam 2021 · M6.0', start: '2021-04-20', end: '2021-07-15', focus: 'GAU' },
  { id: 'dingri', name: 'Dingri, Tibet 2025 · M7.1', start: '2025-01-02', end: '2025-04-15', focus: 'GTK' },
];
