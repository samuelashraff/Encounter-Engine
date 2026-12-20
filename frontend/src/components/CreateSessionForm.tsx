import React, { useState } from 'react';
import { TextField, Button } from '@mui/material';
import '../styles/SessionForm.css';

interface CreateSessionFormProps {
    onCreate: (sessionTitle: string) => void;
}


export default function CreateSessionForm({ onCreate }: CreateSessionFormProps) {
    const [sessionTitle, setSessionTitle] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onCreate(sessionTitle);
    };

    return (
        <div className="sessionform-root sessionform-root-create">
            <span className="sessionform-title">Create a New Game</span>
            <form className="sessionform-form" onSubmit={handleSubmit}>
                <TextField
                    label="Session Title"
                    variant="outlined"
                    fullWidth
                    required
                    value={sessionTitle}
                    onChange={e => setSessionTitle(e.target.value)}
                    slotProps={{ htmlInput: { maxLength: 60 } }} // the server's limit
                    sx={{ mb: 2 }}
                />
                <Button
                    type="submit"
                    variant="contained"
                    fullWidth
                    className="sessionform-join-btn"
                >
                    Create Session
                </Button>
            </form>
        </div>
    );
}