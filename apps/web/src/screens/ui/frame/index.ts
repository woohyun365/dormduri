// Public entry of the frame pieces the auth and account frames share: the screen's column, the logo link home, the
// one-column page, the wide picture of the not-found screen and the screen after leaving, the picture card of the
// screens that could not load, the revision line of the landing and arrival screens, and the document background of a page
// root.
export { BottomAction } from './BottomAction';
export {
  PictureStage,
  pictureStageAction,
  pictureStagePage,
  stagePictureSizes,
} from './PictureStage';
export { DocumentBackground } from './DocumentBackground';
export { formStack } from './formStack';
export { HomeLink } from './HomeLink';
export { moveInPicture } from './moveInPicture';
export { PictureCard, pictureCardPage } from './PictureCard';
export { RevisionNoticeBand } from './RevisionNoticeBand';
export { ServiceBar, serviceBarWidth } from './ServiceBar';
export { PageTrail, type Crumb } from './PageTrail';
export { PageTitleFocus, useFocusPageTitle } from './pageTitle';
export { pageTitleText, recordTitleText } from './pageTitleText';
export {
  ServicePage,
  type DescriptionShown,
  type PageBack,
  type ServicePageLayout,
} from './ServicePage';
export { StandingNotice } from './standingNotice';
export { TitleFocus } from './TitleFocus';
