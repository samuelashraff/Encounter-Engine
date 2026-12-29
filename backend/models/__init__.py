"""The shapes of the data the backend works with, as pydantic models, grouped by subject:

    base         the base for requests, and field types several models share (ids, positions)
    hit_points   HP, and how players see a monster's
    monsters     monsters from the catalog
    tokens       tokens on the board
    sessions     sessions, the people in them, joining and leaving
    accounts     accounts and logging in
    combat       combat and the turn order
    encounters   DMs' saved encounters

Each file has up to three parts:
    kept       what the server keeps (store.py reads and writes it)
    requests   what clients send: anything else is refused before it reaches the database
    sent       what clients are sent (handlers.py decides how much of each a client may see)

Ids are UUID strings (see db.py). Clients know a session by its code instead.
"""
