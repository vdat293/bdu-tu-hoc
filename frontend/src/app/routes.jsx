import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import RequireAuth from '../features/auth/RequireAuth.jsx';
import AuthLayout from '../layouts/AuthLayout.jsx';
import AppLayout from '../layouts/AppLayout.jsx';
import { loadConfessionPage } from './confession-preload.js';
import { PageSpinner } from '../components/feedback/Loading.jsx';

const LoginPage = lazy(() => import('../features/auth/LoginPage.jsx'));
const GpaPage = lazy(() => import('../features/gpa/GpaPage.jsx'));
const InfoPage = lazy(() => import('../features/info/InfoPage.jsx'));
const ExamsPage = lazy(() => import('../features/exams/ExamsPage.jsx'));
const SchedulePage = lazy(() => import('../features/schedule/SchedulePage.jsx'));
const LeaderboardPage = lazy(() => import('../features/leaderboard/LeaderboardPage.jsx'));
const WordFmtPage = lazy(() => import('../features/wordfmt/WordFmtPage.jsx'));
const SurveyPage = lazy(() => import('../features/survey/SurveyPage.jsx'));
const TrainingScorePage = lazy(() => import('../features/training-score/TrainingScorePage.jsx'));
const EnglishPage = lazy(() => import('../features/english/EnglishPage.jsx'));
const EnrollmentPage = lazy(() => import('../features/enrollment/EnrollmentPage.jsx'));
const LearningPage = lazy(() => import('../features/learning/LearningPage.jsx'));
const CourseLearningPage = lazy(() => import('../features/learning/CourseLearningPage.jsx'));
const QuizSetPartPage = lazy(() => import('../features/learning/QuizSetPartPage.jsx'));
const QuizSetPage = lazy(() => import('../features/learning/QuizSetPage.jsx'));
const PracticeBankPage = lazy(() => import('../features/learning/practice-bank/PracticeBankPage.jsx'));
const GuideIndexPage = lazy(() => import('../features/learning/guides/GuideIndexPage.jsx'));
const GuideLessonPage = lazy(() => import('../features/learning/guides/GuideLessonPage.jsx'));
const Inf1003DeployLessonPage = lazy(() => import('../features/learning/guides/inf1003/DeployLessonPage.jsx'));
const Lab5Page = lazy(() => import('../features/learning/guides/inf1003/Lab5Page.jsx'));
const VocabThemesPage = lazy(() => import('../features/vocab/VocabThemesPage.jsx'));
const VocabThemePage = lazy(() => import('../features/vocab/VocabThemePage.jsx'));
const VocabSetPage = lazy(() => import('../features/vocab/VocabSetPage.jsx'));
const VocabGamePage = lazy(() => import('../features/vocab/VocabGamePage.jsx'));
const VocabReviewPage = lazy(() => import('../features/vocab/VocabReviewPage.jsx'));
const GrammarPathsPage = lazy(() => import('../features/grammar/GrammarPathsPage.jsx'));
const GrammarPathPage = lazy(() => import('../features/grammar/GrammarPathPage.jsx'));
const GrammarLessonPage = lazy(() => import('../features/grammar/GrammarLessonPage.jsx'));
const ClubDirectoryPage = lazy(() => import('../features/clubs/pages/ClubDirectoryPage.jsx'));
const ClubDetailPage = lazy(() => import('../features/clubs/pages/ClubDetailPage.jsx'));
const TtcdsPage = lazy(() => import('../features/ttcds/TtcdsPage.jsx'));
const TtcdsHubPage = lazy(() => import('../features/ttcds/TtcdsHubPage.jsx'));
const TtcdsGroupPage = lazy(() => import('../features/ttcds/TtcdsGroupPage.jsx'));
const TtcdsStudentPage = lazy(() => import('../features/ttcds/TtcdsStudentPage.jsx'));
const TtcdsLookupPage = lazy(() => import('../features/ttcds/TtcdsLookupPage.jsx'));
const ConfessionPage = lazy(loadConfessionPage);
const ConfessionProfilePage = lazy(() => import('../features/confession/ConfessionProfilePage.jsx'));
const SettingsPage = lazy(() => import('../features/settings/SettingsPage.jsx'));
const GradeCardShowcasePage = lazy(() => import('../components/grades/GradeCardShowcasePage.jsx'));
const NotFoundPage = lazy(() => import('../features/NotFoundPage.jsx'));

function Lazy({ children, fallback = null }) { return <Suspense fallback={fallback}>{children}</Suspense>; }

function SimulationDocument() {
  useEffect(() => {
    window.location.replace(window.location.href);
  }, []);
  return <PageSpinner />;
}

export default function AppRoutes() {
  return <Routes>
    <Route path="/learning/mo-phong" element={<SimulationDocument />} />
    <Route path="/learning/mo-phong/INF0983" element={<SimulationDocument />} />
    <Route element={<AuthLayout />}><Route path="/login" element={<Lazy><LoginPage /></Lazy>} /></Route>
    <Route path="/" element={<RequireAuth><AppLayout /></RequireAuth>}>
      <Route index element={<Navigate to="/gpa" replace />} />
      <Route path="gpa" element={<Lazy><GpaPage /></Lazy>} />
      <Route path="info" element={<Lazy><InfoPage /></Lazy>} />
      <Route path="setting" element={<Lazy><SettingsPage /></Lazy>} />
      <Route path="settings" element={<Navigate to="/setting" replace />} />
      <Route path="exams" element={<Lazy><ExamsPage /></Lazy>} />
      <Route path="schedule" element={<Lazy><SchedulePage /></Lazy>} />
      <Route path="leaderboard" element={<Lazy><LeaderboardPage /></Lazy>} />
      <Route path="wordfmt" element={<Lazy><WordFmtPage /></Lazy>} />
      <Route path="survey" element={<Lazy><SurveyPage /></Lazy>} />
      <Route path="training-score" element={<Lazy><TrainingScorePage /></Lazy>} />
      <Route path="english" element={<Lazy><EnglishPage /></Lazy>} />
      <Route path="enrollment" element={<Lazy><EnrollmentPage /></Lazy>} />
      <Route path="learning" element={<Lazy><LearningPage /></Lazy>} />
      <Route path="learning/:courseCode" element={<Lazy><CourseLearningPage /></Lazy>} />
      <Route path="learning/:courseCode/quiz-sets/:setId" element={<Lazy><QuizSetPage /></Lazy>} />
      <Route path="learning/:courseCode/quiz-sets/:setId/parts/:partIndex/:mode" element={<Lazy><QuizSetPartPage /></Lazy>} />
      <Route path="learning/:courseCode/practice" element={<Lazy><PracticeBankPage /></Lazy>} />
      <Route path="learning/:courseCode/guides" element={<Lazy><GuideIndexPage /></Lazy>} />
      <Route path="learning/INF1003/guides/bai-2" element={<Lazy><Inf1003DeployLessonPage /></Lazy>} />
      <Route path="learning/INF1003/guides/bai-5" element={<Lazy><Lab5Page /></Lazy>} />
      <Route path="learning/:courseCode/guides/:lessonId/:stepId" element={<Lazy><GuideLessonPage /></Lazy>} />
      <Route path="vocab" element={<Lazy><VocabThemesPage /></Lazy>} />
      <Route path="vocab/set/:setId" element={<Lazy><VocabSetPage /></Lazy>} />
      <Route path="vocab/set/:setId/:mode" element={<Lazy><VocabGamePage /></Lazy>} />
      <Route path="vocab/review" element={<Navigate to="/vocab" replace />} />
      <Route path="vocab/review/:mode" element={<Lazy><VocabReviewPage /></Lazy>} />
      <Route path="vocab/:slug" element={<Lazy><VocabThemePage /></Lazy>} />
      <Route path="grammar" element={<Lazy><GrammarPathsPage /></Lazy>} />
      <Route path="grammar/path/:pathId" element={<Lazy><GrammarPathPage /></Lazy>} />
      <Route path="grammar/lesson/:lessonId" element={<Lazy><GrammarLessonPage /></Lazy>} />
      <Route path="clans" element={<Lazy><ClubDirectoryPage /></Lazy>} />
      <Route path="clans/:clanId" element={<Lazy><ClubDetailPage /></Lazy>} />
      <Route path="confession" element={<Lazy fallback={<PageSpinner label="Đang tải BDU Confession…" />}><ConfessionPage /></Lazy>} />
      <Route path="confession/profile/:mssv" element={<Lazy><ConfessionProfilePage /></Lazy>} />
      <Route path="mystudent" element={<Lazy><TtcdsPage /></Lazy>} />
      <Route path="ttcds" element={<Lazy><TtcdsHubPage /></Lazy>} />
      <Route path="ttcds/sinh-vien-cua-toi" element={<Navigate to="/mystudent" replace />} />
      <Route path="ttcds/groups/:id" element={<Lazy><TtcdsGroupPage /></Lazy>} />
      <Route path="ttcds/students/:mssv" element={<Lazy><TtcdsStudentPage /></Lazy>} />
<Route path="ttcds/lookup" element={<Lazy><TtcdsLookupPage /></Lazy>} />
<Route path="ttcds/search" element={<Lazy><TtcdsLookupPage /></Lazy>} />
<Route path="ttcds/tra-cuu" element={<Lazy><TtcdsLookupPage /></Lazy>} />
<Route path="ttcds/students" element={<Lazy><TtcdsLookupPage /></Lazy>} />
    </Route>
    <Route path="/grade-card-gallery" element={<Lazy><GradeCardShowcasePage /></Lazy>} />
    {/* 404 đứng riêng một trang, không mượn khung sidebar/topbar của cổng. */}
    <Route path="*" element={<Lazy><NotFoundPage /></Lazy>} />
  </Routes>;
}
