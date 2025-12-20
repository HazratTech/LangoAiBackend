import { Router } from 'express';
import { getUserStats, getLeaderboard, updateProfile, claimDailyTokens, adReward, claimReferral, deleteAccount } from '../controllers/userController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/stats', requireAuth, getUserStats);
router.get('/leaderboard', requireAuth, getLeaderboard);
router.post('/profile', requireAuth, updateProfile);
router.post('/claim-daily', requireAuth, claimDailyTokens);
router.post('/ad-reward', requireAuth, adReward);
router.post('/claim-referral', requireAuth, claimReferral);
router.delete('/', requireAuth, deleteAccount);

export default router;
