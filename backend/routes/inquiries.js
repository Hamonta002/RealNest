const express = require('express')
const jwt = require('jsonwebtoken')

const router = express.Router()
const SECRET = process.env.JWT_SECRET || 'realnest-development-secret'

function requireAuth(req, res, next) {
    const token = req.headers.authorization?.replace('Bearer ', '')

    try {
        req.user = jwt.verify(token, SECRET)
        next()
    } catch {
        return res.status(401).json({
            message: 'Please sign in to view messages.'
        })
    }
}

module.exports = ({ loadStore, saveStore }) => {
    router.get('/mine', requireAuth, async (req, res) => {
        const store = await loadStore()

        if (!['agent', 'admin'].includes(req.user.role)) {
            return res.status(403).json({
                message: 'Only agent accounts can view seller messages.'
            })
        }

        const properties =
            req.user.role === 'admin'
                ? store.properties
                : store.properties.filter(
                    property => property.owner_id === req.user.userId
                )

        const propertyIds = new Set(
            properties.map(property => property.id)
        )

        const propertyMap = new Map(
            properties.map(property => [property.id, property])
        )

        const messages = store.inquiries
            .filter(inquiry => propertyIds.has(inquiry.propertyId))
            .map(inquiry => ({
                ...inquiry,
                property: propertyMap.get(inquiry.propertyId) || null
            }))

        res.json(messages)
    })

    router.patch('/:id/read', requireAuth, async (req, res) => {
        const store = await loadStore()

        const inquiry = store.inquiries.find(
            item => item.id === Number(req.params.id)
        )

        if (!inquiry) {
            return res.status(404).json({
                message: 'Message not found.'
            })
        }

        const property = store.properties.find(
            item => item.id === inquiry.propertyId
        )

        const canUpdate =
            req.user.role === 'admin' ||
            property?.owner_id === req.user.userId

        if (!canUpdate) {
            return res.status(403).json({
                message: 'You cannot update this message.'
            })
        }

        inquiry.status = 'read'
        await saveStore(store)

        res.json({
            message: 'Message marked as read.',
            inquiry
        })
    })

    return router
}
