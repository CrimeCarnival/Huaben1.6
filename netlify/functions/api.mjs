import { getDeployStore, getStore } from '@netlify/blobs';
import { handle } from '../../backend/api.mjs';

export const config = { path: '/api/*' };

export default async function api(request, context) {
  // Unpublished deploys, including old permalinks, must not write to the live catalog.
  const storeForDeploy = context.deploy?.published === false ? getDeployStore : getStore;
  return handle(request, {
    store: storeForDeploy({ name: 'crous-v1', consistency: 'strong' }),
    ip: context.ip,
    password: process.env.ADMIN_PASSWORD,
    imgbedToken: process.env.IMGBED_TOKEN
  });
}
