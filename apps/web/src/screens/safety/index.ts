// Public entry of the safety screens: the record of reports and measures, one report's and one measure's page, the block
// list, and the model their controllers (src/safety) map the answers with.
export { BlocksScreen, type BlocksNotice } from './components/BlocksScreen';
export { MeasureDetailScreen } from './components/MeasureDetailScreen';
export { RecordsScreen } from './components/RecordsScreen';
export { ReportDetailScreen } from './components/ReportDetailScreen';
export { blocksCopy, measureLabels, reportTitle } from './model/safetyCopy';
export {
  toBlockRow,
  toMeasureDetail,
  toMeasureRow,
  toReportDetail,
  toReportRow,
} from './model/safetyAnswers';
export type { MoreRead } from './model/safetyRows';
export {
  nextToRead,
  OUTSIDE_SEASON,
  SEASON_PAGE,
  toRecordRows,
  toSeasonLines,
  type SeasonPages,
} from './model/seasonRecords';
