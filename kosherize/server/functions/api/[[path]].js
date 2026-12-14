import { proxy } from '../../pages/proxy.js';

export const onRequest = (context) => proxy(context);
