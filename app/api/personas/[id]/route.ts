import { NextResponse } from 'next/server'
import { readsFolders } from '@/lib/providers/directory'
import { prisma } from '@/lib/db'
import { lookupFields } from '@/lib/lookups'
import { toEffort } from '@/lib/providers/types'
import { voiceColumn } from '@/lib/speech/engines'
import { personaChanged } from '@/lib/runner'

// GET /api/personas/:id - Get a single persona
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  try {
    const persona = await prisma.persona.findUnique({
      where: { id },
    })

    if (!persona) {
      return NextResponse.json(
        { error: 'Persona not found' },
        { status: 404 }
      )
    }

    return NextResponse.json(persona)
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to fetch persona' },
      { status: 500 }
    )
  }
}

// PUT /api/personas/:id - Update a persona
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  try {
    const body = await request.json()
    
    const persona = await prisma.persona.update({
      where: { id },
      data: {
        name: body.name,
        avatar: body.avatar || null,
        systemPrompt: body.systemPrompt,
        position: body.position || null,
        temperature: body.temperature ?? 0.7,
        effort: toEffort(body.effort),
        maxTokens: body.maxTokens ?? 1024,
        provider: body.provider,
        model: body.model,
        folder: readsFolders(body.provider) ? body.folder || null : null,
        ...lookupFields(body),
        voice: voiceColumn(body.voice),
      },
    })

    personaChanged()

    return NextResponse.json(persona)
  } catch (error) {
    console.error('Failed to update persona:', error)
    return NextResponse.json(
      { error: 'Failed to update persona' },
      { status: 500 }
    )
  }
}

// DELETE /api/personas/:id - Delete a persona
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  try {
    await prisma.persona.delete({
      where: { id },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Failed to delete persona:', error)
    return NextResponse.json(
      { error: 'Failed to delete persona' },
      { status: 500 }
    )
  }
}
