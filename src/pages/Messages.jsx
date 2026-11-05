import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
    getMyMessages,
    markMessageRead
} from '../lib/api'
import '../styles/Messages.css'

function Messages() {
    const [messages, setMessages] = useState([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    useEffect(() => {
        getMyMessages()
            .then(setMessages)
            .catch(error => setError(error.message))
            .finally(() => setLoading(false))
    }, [])

    const handleMarkRead = async id => {
        try {
            await markMessageRead(id)

            setMessages(current =>
                current.map(message =>
                    message.id === id
                        ? { ...message, status: 'read' }
                        : message
                )
            )
        } catch (error) {
            setError(error.message)
        }
    }

    if (loading) {
        return (
            <main className="messages-page">
                <p>Loading messages...</p>
            </main>
        )
    }

    return (
        <main className="messages-page">
            <header className="messages-header">
                <div>
                    <p className="messages-eyebrow">Seller inbox</p>
                    <h1>Messages from buyers</h1>
                    <p>
                        View inquiries sent about your property listings.
                    </p>
                </div>

                <Link to="/add-property" className="messages-add-link">
                    List a property
                </Link>
            </header>

            {error && (
                <div className="messages-error">
                    {error}
                </div>
            )}

            {messages.length === 0 ? (
                <section className="messages-empty">
                    <div className="messages-empty-icon">✉</div>
                    <h2>No messages yet</h2>
                    <p>
                        Buyer inquiries for your listings will appear here.
                    </p>
                </section>
            ) : (
                <section className="messages-list">
                    {messages.map(message => (
                        <article
                            key={message.id}
                            className={`message-card ${message.status === 'unread'
                                    ? 'message-card--unread'
                                    : ''
                                }`}
                        >
                            <div className="message-card-header">
                                <div>
                                    <span className="message-status">
                                        {message.status === 'unread'
                                            ? 'Unread'
                                            : 'Read'}
                                    </span>

                                    <h2>{message.name}</h2>
                                    <p>{message.email}</p>
                                </div>

                                <time>
                                    {new Date(
                                        message.created_at
                                    ).toLocaleString()}
                                </time>
                            </div>

                            <div className="message-property">
                                <strong>
                                    {message.property?.title ||
                                        'Property inquiry'}
                                </strong>

                                <span>
                                    {message.property?.location || ''}
                                </span>
                            </div>

                            <p className="message-text">
                                {message.message}
                            </p>

                            <div className="message-actions">
                                {message.phone && (
                                    <a href={`tel:${message.phone}`}>
                                        Call buyer
                                    </a>
                                )}

                                <a href={`mailto:${message.email}`}>
                                    Reply by email
                                </a>

                                {message.status === 'unread' && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            handleMarkRead(message.id)
                                        }
                                    >
                                        Mark as read
                                    </button>
                                )}
                            </div>
                        </article>
                    ))}
                </section>
            )}
        </main>
    )
}

export default Messages
