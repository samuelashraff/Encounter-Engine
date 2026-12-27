import { Routes, Route, useParams } from 'react-router-dom';
import HomePage from './pages/HomePage';
import SessionPage from './pages/SessionPage';
import AuthPage from './pages/AuthPage';

/** A fresh SessionPage per session, so nothing carries over when the code in the URL changes. */
function SessionRoute() {
    const { sessionId } = useParams();
    return <SessionPage key={sessionId} />;
}

function App() {
    return (
        <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/session/:sessionId" element={<SessionRoute />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/signup" element={<AuthPage mode="signup" />} />
        </Routes>
    );
}

export default App;
