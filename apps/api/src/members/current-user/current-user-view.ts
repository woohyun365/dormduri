// Members re-exports the current-user read model (profiles) for feature read models such as the home
// dashboard. Feature domains do not import profiles directly. The Nest module is re-exported separately
// (`current-user-view.module.ts`) so service consumers do not load the module graph.
export { CurrentUserViewService } from '../../profiles/current-user/current-user-view.service.js';
