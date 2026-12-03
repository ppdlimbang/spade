import { defineConfig } from '@neon/config/v1';

export default defineConfig({
  auth: true,
  dataApi: true,
  buckets: { 'spade-media': { access: 'public_read' } },
  functions: {
    signupload: { name: 'SPaDe signed media uploads', source: './functions/signupload.js' }
  }
});
