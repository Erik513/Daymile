import { servePlanner } from './server.mjs';
import { workspaceRepository } from '../data/workspace.mjs';
import { assets } from './assets.generated.mjs';

export default {
  fetch(request, env) {
    const userId = request.headers.get('oai-authenticated-user-id');
    const database = env.DB.withSession?.('first-primary') ?? env.DB;
    return servePlanner(request, assets, userId, workspaceRepository(database));
  }
};
