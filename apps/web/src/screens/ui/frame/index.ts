// Public entry of the frame pieces the auth and account frames share: the screen's column, the logo link home, the
// one-column page and card, the picture card of the arrival and exception screens (not found, a screen or the service
// that could not load), the revision line of the landing and arrival screens, and the document background of a page
// root.
export { BottomAction } from './BottomAction';
export {
  PictureStage,
  pictureStageAction,
  pictureStagePage,
  stagePictureSizes,
} from './PictureStage';
export { DocumentBackground } from './DocumentBackground';
export { FormColumn, formStack } from './FormColumn';
export { cardFromMd, cardPageCenter, cardPageMargin, cardShapeFromMd } from './frameLayout';
export { HomeLink } from './HomeLink';
export { moveInPicture } from './moveInPicture';
export { PictureCard, pictureCardPage } from './PictureCard';
export { RevisionNoticeBand } from './RevisionNoticeBand';
export { ServiceBar, serviceBarWidth } from './ServiceBar';
export { PageTrail, type Crumb } from './PageTrail';
export { PageTitleFocus, useFocusPageTitle } from './pageTitle';
export { pageTitleText } from './pageTitleText';
export { PageSection, ServicePage, type PageBack, type ServicePageLayout } from './ServicePage';
export { StandingNotice } from './standingNotice';
