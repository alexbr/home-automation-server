import { Router } from 'express';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';

const router = Router();

router.all('/', checkAuth(settings));

/* GET home page. */
router.get('/', (_req, res) => {
  res.render('index', {
    urlPrefix: settings.urlPrefix,
    title: "Alex's Home Automation Server",
  });
});

/** Express router serving the authenticated home automation landing page (`/`). */
export default router;
