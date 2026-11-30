import React, { useState } from 'react';
import { TextField, Button } from '@mui/material';
import '../styles/SessionForm.css';

interface CreateSessionFormProps {
  onCreate: (sessionTitle: string, numPlayers: number) => void;
}


export default function CreateSessionForm({ onCreate }: CreateSessionFormProps) {
    const [sessionTitle, setSessionTitle] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onCreate(sessionTitle, 1);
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
                    slotProps={{
                        input: { style: { color: '#fff' } },
                        inputLabel: { style: { color: '#fff' } }
                    }}
                    sx={{
                        mb: 2,
                        '& .MuiOutlinedInput-root': {
                            '& fieldset': { borderColor: '#bb1e1eff' },
                            '&:hover fieldset': { borderColor: '#bb1e1eff' },
                            '&.Mui-focused fieldset': { borderColor: '#bb1e1eff' },
                        },
                    }}
                />
                <Button
                    type="submit"
                    variant="contained"
                    fullWidth
                    className="sessionform-join-btn sessionform-create-btn"
                >
          Create Session
                </Button>
            </form>
        </div>
    );
}