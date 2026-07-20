# SmartBite API

SmartBite backend built with Express, MongoDB, Mongoose, JWT authentication, Paymob, Cloudinary, Pinecone, RAG, Menu Agent, and Order Agent.

## Requirements

- Node.js 20.19 or newer
- MongoDB Atlas or another MongoDB replica set with transaction support
- SMTP credentials
- Pinecone index matching `AI_EMBEDDING_DIMENSIONS`
- AI provider credentials
- Paymob credentials for card payments
- Google OAuth credentials when Google login is enabled

## Local setup

```bash
cp .env.example .env
npm ci
npm run dev
```

The default API origin is `http://localhost:3000`.

## Required configuration

Fill every empty value in `.env` before running production. The most important groups are:

- Application: `NODE_ENV`, `PORT`, `MONGO_URI`, `SESSION_SECRET`, `CORS_ORIGIN`
- Authentication: `JWT_SECRET`, `REFRESH_JWT_SECRET`, token expiry values
- User app and Google OAuth: `USER_APP_URL`, `FRONTEND_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`
- Email: `EMAIL_USER`, `EMAIL_PASS`
- AI and RAG: `AI_BASE_URL`, `AI_API_KEY`, `AI_CHAT_MODEL`, `AI_EMBEDDING_MODEL`, `AI_EMBEDDING_DIMENSIONS`, `PINECONE_API_KEY`, `PINECONE_INDEX_NAME`, `PINECONE_NAMESPACE`
- Paymob: `PAYMOB_API_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_INTEGRATION_ID`, `PAYMOB_HMAC_SECRET`, `PAYMOB_NOTIFICATION_URL`, `PAYMOB_REDIRECTION_URL`
- Cloudinary: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

Paymob's notification URL must be a publicly accessible HTTPS URL ending with `/api/webhooks/paymob`. The redirection URL should point to the user app's `/payment/result` route.

## Commands

```bash
npm run check
npm test
npm start
```

## Deployment

Deploy this folder as a persistent Node.js service on a platform that supports MongoDB transactions and the AI dependencies. Set all environment variables in the hosting dashboard. The frontend can be deployed separately to Vercel and connected through `VITE_API_BASE_URL` and `CORS_ORIGIN`.
