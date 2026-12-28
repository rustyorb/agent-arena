"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { VoiceSettings } from "@/components/voice-settings";
import { useToast } from "@/hooks/use-toast";
import { DIRECTORY, isAgent } from "@/lib/providers/directory";
import { isLocalServer } from "@/lib/local-models";
import { LocalLineup } from "@/components/local-lineup";
import { useLocalServers } from "@/lib/use-local-servers";
import { ConductorSettings, DEFAULT_CONDUCTOR, resolveConductor } from "@/lib/conductor";

type ProviderStatus = "unconfigured" | "testing" | "valid" | "invalid";

interface ProviderConfig {
  id: string;
  name: string;
  requiresKey: boolean;
  optionalKey?: boolean; // takes a key, works without one
  status: ProviderStatus;
  key: string;
  url: string;
  defaultUrl: string;
  modelCount: number;
  isCustom?: boolean;
  isAgent?: boolean; // a program on the server, on the user's own plan
}

// User-defined OpenAI-compatible providers (vLLM, LocalAI, text-gen-webui, ...)
interface CustomProviderDef {
  id: string;
  name: string;
  url: string;
}

const INITIAL_PROVIDERS: ProviderConfig[] = DIRECTORY.map((p) => ({
  id: p.id,
  name: p.name,
  requiresKey: p.key === "required",
  optionalKey: p.key === "optional",
  isAgent: p.agent,
  status: "unconfigured",
  key: "",
  url: p.url,
  defaultUrl: p.url,
  modelCount: 0,
}));

// Providers someone has saved a key or tested before, plus the ones that run
// at home and need no setup
const cachedCount = (id: string) => {
  try {
    return JSON.parse(localStorage.getItem(`models-${id}`) || "[]").length;
  } catch {
    return 0;
  }
};

const isSetUp = (p: ProviderConfig) =>
  p.isCustom || p.key !== "" || p.status === "valid" || p.id === "lmstudio" || p.id === "ollama";

export default function SettingsPage() {
  const [providers, setProviders] = useState<ProviderConfig[]>(INITIAL_PROVIDERS);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [opened, setOpened] = useState<string[]>([]); // cards that stay, whatever is typed in them
  const [search, setSearch] = useState("");
  const [conductor, setConductor] = useState<ConductorSettings>(DEFAULT_CONDUCTOR);
  const [servers, lookAtServers] = useLocalServers();
  const { toast } = useToast();

  useEffect(() => {
    // Load saved keys + URL overrides + custom providers from localStorage
    const saved = localStorage.getItem("agent-arena-keys");
    const savedUrls = localStorage.getItem("agent-arena-urls");
    const savedCustom = localStorage.getItem("agent-arena-custom-providers");
    const keys = saved ? JSON.parse(saved) : {};
    const urls = savedUrls ? JSON.parse(savedUrls) : {};
    const customDefs: CustomProviderDef[] = savedCustom ? JSON.parse(savedCustom) : [];

    const customConfigs: ProviderConfig[] = customDefs.map((c) => ({
      id: c.id,
      name: c.name,
      requiresKey: false,
      status: (keys[c.id] ? "valid" : "unconfigured") as ProviderStatus,
      key: keys[c.id] || "",
      url: urls[c.id] || c.url,
      defaultUrl: c.url,
      modelCount: cachedCount(c.id),
      isCustom: true,
      optionalKey: true,
    }));

    setProviders([
      ...INITIAL_PROVIDERS.map((p) => ({
        ...p,
        key: keys[p.id] || "",
        url: urls[p.id] || p.defaultUrl,
        status: (keys[p.id] || urls[p.id] ? "valid" : "unconfigured") as ProviderStatus,
        modelCount: cachedCount(p.id),
      })),
      ...customConfigs,
    ]);

    // Load Prompt Lab (conductor) settings
    try {
      setConductor(resolveConductor(JSON.parse(localStorage.getItem("agent-arena-conductor") || "{}")));
    } catch {}

    // Check local providers with their saved URLs
    checkLocalProviders(urls);
  }, []);

  const keepOpen = (id: string) => setOpened((prev) => (prev.includes(id) ? prev : [...prev, id]));

  // Chats under way hold the settings they were started with. Returns whether
  // all of them took the new ones.
  const updateChats = async (settings: ConductorSettings) => {
    try {
      const runs: Array<{ conversationId: string }> = await (await fetch("/api/runs")).json();
      const answers = await Promise.all(
        runs.map((run) =>
          fetch(`/api/conversations/${run.conversationId}/run`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "set", conductor: settings }),
          })
        )
      );
      return answers.every((res) => res.ok);
    } catch {
      return false;
    }
  };

  const saveConductor = async () => {
    const resolved = resolveConductor(conductor);
    setConductor(resolved);
    localStorage.setItem("agent-arena-conductor", JSON.stringify(resolved));
    toast(
      (await updateChats(resolved))
        ? { title: "Saved", description: "Prompt Lab settings apply to every new turn." }
        : { title: "Saved, but not everywhere", description: "Chats already running keep the old settings until you pause and resume them.", variant: "destructive" }
    );
  };

  const resetConductor = async () => {
    setConductor(DEFAULT_CONDUCTOR);
    localStorage.removeItem("agent-arena-conductor");
    toast(
      (await updateChats(DEFAULT_CONDUCTOR))
        ? { title: "Reset", description: "Prompt Lab restored to defaults." }
        : { title: "Reset, but not everywhere", description: "Chats already running keep the old settings until you pause and resume them.", variant: "destructive" }
    );
  };

  const checkLocalProviders = async (urls: Record<string, string>) => {
    for (const id of ["lmstudio", "ollama", ...DIRECTORY.filter((p) => p.agent).map((p) => p.id)]) {
      try {
        const res = await fetch(`/api/validate/${id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apiUrl: urls[id] || DIRECTORY.find((p) => p.id === id)!.url }),
        });
        const data = await res.json();
        // Agents and local servers need no key, so they're ready to pick right away
        if (data.valid) localStorage.setItem(`models-${id}`, JSON.stringify(data.models));
        // Without a saved address, chats use the one the server was started with.
        // If nobody's there, they have to go to the one that just answered.
        if (data.valid && isLocalServer(id) && !urls[id] && !(await lookAtServers())?.[id].up) {
          const savedUrls = JSON.parse(localStorage.getItem("agent-arena-urls") || "{}");
          savedUrls[id] = DIRECTORY.find((p) => p.id === id)!.url;
          localStorage.setItem("agent-arena-urls", JSON.stringify(savedUrls));
          await lookAtServers();
        }
        setProviders((prev) =>
          prev.map((p) =>
            p.id === id
              ? { ...p, status: data.valid ? "valid" : "invalid", modelCount: data.modelCount || 0 }
              : p
          )
        );
      } catch {
        setProviders((prev) =>
          prev.map((p) => (p.id === id ? { ...p, status: "invalid" } : p))
        );
      }
    }
  };

  const testProvider = async (providerId: string) => {
    const provider = providers.find((p) => p.id === providerId);
    if (!provider) return;

    keepOpen(providerId);
    setProviders((prev) =>
      prev.map((p) => (p.id === providerId ? { ...p, status: "testing" } : p))
    );

    try {
      const res = await fetch(`/api/validate/${providerId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: provider.key, apiUrl: provider.url }),
      });
      const data = await res.json();

      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? { ...p, status: data.valid ? "valid" : "invalid", modelCount: data.modelCount || 0 }
            : p
        )
      );

      if (data.valid) {
        // Save key + URL to localStorage so chat/judge/forge hit the same host we just validated
        const saved = JSON.parse(localStorage.getItem("agent-arena-keys") || "{}");
        saved[providerId] = provider.key;
        localStorage.setItem("agent-arena-keys", JSON.stringify(saved));

        const savedUrls = JSON.parse(localStorage.getItem("agent-arena-urls") || "{}");
        savedUrls[providerId] = provider.url;
        localStorage.setItem("agent-arena-urls", JSON.stringify(savedUrls));

        // Cache the model list — persona editor and Instant Matchups dropdowns read this
        if (Array.isArray(data.models)) {
          localStorage.setItem(`models-${providerId}`, JSON.stringify(data.models));
        }
        if (isLocalServer(providerId)) lookAtServers();

        toast({ title: "Success", description: `${provider.name} connected! Found ${data.modelCount} models.` });
      } else {
        toast({ title: "Error", description: `${provider.isAgent ? `${provider.name} isn't installed on the computer running Agent Arena.` : `${provider.name} did not accept that. Check the key and the address.`}`, variant: "destructive" });
      }
    } catch (err) {
      setProviders((prev) =>
        prev.map((p) => (p.id === providerId ? { ...p, status: "invalid" } : p))
      );
      toast({ title: "Error", description: `Connection failed`, variant: "destructive" });
    }
  };

  const updateKey = (providerId: string, key: string) => {
    keepOpen(providerId);
    setProviders((prev) =>
      prev.map((p) =>
        p.id === providerId ? { ...p, key, status: "unconfigured" as ProviderStatus } : p
      )
    );
  };

  const updateUrl = (providerId: string, url: string) => {
    keepOpen(providerId);
    setProviders((prev) =>
      prev.map((p) =>
        p.id === providerId ? { ...p, url, status: "unconfigured" as ProviderStatus } : p
      )
    );
  };

  const addCustomProvider = () => {
    const name = newName.trim();
    const url = newUrl.trim().replace(/\/+$/, "");
    if (!name || !url) return;

    const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;
    if (!id.slice(7) || providers.some((p) => p.id === id)) {
      toast({ title: "Error", description: "A provider with that name already exists.", variant: "destructive" });
      return;
    }

    const defs: CustomProviderDef[] = JSON.parse(localStorage.getItem("agent-arena-custom-providers") || "[]");
    defs.push({ id, name, url });
    localStorage.setItem("agent-arena-custom-providers", JSON.stringify(defs));

    setProviders((prev) => [
      ...prev,
      {
        id,
        name,
        requiresKey: false,
        status: "unconfigured",
        key: "",
        url,
        defaultUrl: url,
        modelCount: 0,
        isCustom: true,
        optionalKey: true,
      },
    ]);
    setNewName("");
    setNewUrl("");
    toast({ title: "Added", description: `${name} added. Test it to load its models.` });
  };

  const removeCustomProvider = (providerId: string) => {
    const defs: CustomProviderDef[] = JSON.parse(localStorage.getItem("agent-arena-custom-providers") || "[]");
    localStorage.setItem(
      "agent-arena-custom-providers",
      JSON.stringify(defs.filter((d) => d.id !== providerId))
    );

    // Clean up its key, URL override, and cached models
    const keys = JSON.parse(localStorage.getItem("agent-arena-keys") || "{}");
    delete keys[providerId];
    localStorage.setItem("agent-arena-keys", JSON.stringify(keys));
    const urls = JSON.parse(localStorage.getItem("agent-arena-urls") || "{}");
    delete urls[providerId];
    localStorage.setItem("agent-arena-urls", JSON.stringify(urls));
    localStorage.removeItem(`models-${providerId}`);

    setProviders((prev) => prev.filter((p) => p.id !== providerId));
  };

  const shown = providers.filter((p) => isSetUp(p) || opened.includes(p.id));
  const rest = providers.filter(
    (p) => !shown.includes(p) && p.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  const getStatusBadge = (status: ProviderStatus, modelCount: number) => {
    switch (status) {
      case "valid":
        return <Badge >{modelCount} models</Badge>;
      case "invalid":
        return <Badge variant="destructive">Invalid</Badge>;
      case "testing":
        return <Badge variant="secondary">Testing</Badge>;
      default:
        return <Badge variant="outline">Not configured</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-muted-foreground">Where your models come from, and how the chats are run</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {shown.map((provider) => (
          <Card key={provider.id}>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">{provider.name}</CardTitle>
                <div className="flex items-center gap-2">
                  {getStatusBadge(provider.status, provider.modelCount)}
                  {provider.isCustom && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                      title="Remove provider"
                      onClick={() => removeCustomProvider(provider.id)}
                    >
                      ✕
                    </Button>
                  )}
                </div>
              </div>
              <CardDescription>
                {provider.isCustom
                  ? "Custom OpenAI-compatible"
                  : provider.isAgent
                    ? "Installed here, and runs on your own plan. No key."
                  : provider.requiresKey
                    ? "Requires API key"
                    : provider.optionalKey
                      ? "Key optional"
                      : "Local provider"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(provider.requiresKey || provider.optionalKey) && (
                <div className="flex gap-2">
                  <Input
                    autoFocus={opened.includes(provider.id) && !provider.key}
                    type={showKeys[provider.id] ? "text" : "password"}
                    placeholder={provider.optionalKey ? "API Key (optional)" : "API Key"}
                    value={provider.key}
                    onChange={(e) => updateKey(provider.id, e.target.value)}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setShowKeys((prev) => ({ ...prev, [provider.id]: !prev[provider.id] }))
                    }
                  >
                    {showKeys[provider.id] ? "Hide" : "Show"}
                  </Button>
                </div>
              )}
              {!provider.isAgent && <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-muted-foreground">API URL</span>
                  {provider.url !== provider.defaultUrl && (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      onClick={() => updateUrl(provider.id, provider.defaultUrl)}
                    >
                      Reset to default
                    </button>
                  )}
                </div>
                <Input
                  className="font-mono text-xs"
                  placeholder={provider.defaultUrl}
                  value={provider.url}
                  onChange={(e) => updateUrl(provider.id, e.target.value)}
                />
              </div>}
              <Button
                onClick={() => testProvider(provider.id)}
                disabled={provider.status === "testing" || (provider.requiresKey && !provider.key)}
                variant={provider.status === "valid" ? "secondary" : "default"}
                className="w-full"
              >
                {provider.status === "testing" ? "Testing" : "Test & Fetch Models"}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <LocalLineup servers={servers} onLookAgain={lookAtServers} />

      <Card>
        <CardHeader>
          <CardTitle>Add a provider</CardTitle>
          <CardDescription>Pick one and paste its key, or connect a server of your own.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <Input
            placeholder="Find a provider"
            aria-label="Find a provider"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {rest.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => keepOpen(p.id)}
                className="rounded-full border px-3.5 py-1.5 text-sm hover:border-input hover:bg-accent"
              >
                {p.name}
              </button>
            ))}
            {rest.length === 0 && (
              <p className="text-sm text-muted-foreground">Not in the list. Add it below by its address.</p>
            )}
          </div>

          <form
            className="grid gap-3 border-t pt-5 sm:grid-cols-[1fr_2fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              addCustomProvider();
            }}
          >
            <Input
              placeholder="My vLLM box"
              aria-label="Name of your own provider"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Input
              className="font-mono text-xs"
              placeholder="http://192.168.0.50:8000/v1"
              aria-label="Its address"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!newName.trim() || !newUrl.trim()}>
              Add my own
            </Button>
            <p className="text-xs text-muted-foreground sm:col-span-3">
              Anything that speaks OpenAI’s API: vLLM, LocalAI, text-gen-webui, llama.cpp, LiteLLM.
            </p>
          </form>
        </CardContent>
      </Card>

      <VoiceSettings />

      {/* Prompt Lab: the orchestration prompts + context knobs */}
      <Card>
        <CardHeader>
          <CardTitle>Prompt Lab</CardTitle>
          <CardDescription>
            The hidden prompts that conduct every conversation — tune them to fight repetition,
            change pacing, or reshape the vibe entirely. Applies to all new turns.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>History depth (messages each persona sees, 0 for all)</Label>
              <Input
                type="number"
                min={0}
                value={conductor.historyDepth}
                onChange={(e) =>
                  setConductor((c) => ({ ...c, historyDepth: parseInt(e.target.value) || 0 }))
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Leave it at 0 and nobody forgets how they opened. Models with less room drop the oldest messages by themselves.
              </p>
            </div>
            <div>
              <Label>Turn cap (0 for none)</Label>
              <Input
                type="number"
                min={0}
                value={conductor.messageCap}
                onChange={(e) =>
                  setConductor((c) => ({ ...c, messageCap: parseInt(e.target.value) || 0 }))
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                “Keep going” stops here. Every chat also has a budget, in its members panel.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Memory for local models (tokens)</Label>
              <Input
                type="number"
                min={2048}
                step={1024}
                value={conductor.localContext}
                onChange={(e) =>
                  setConductor((c) => ({ ...c, localContext: parseInt(e.target.value) || 0 }))
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                More lets them remember further back, and takes more graphics memory.
              </p>
            </div>
            <div>
              <Label>Thinking for local models (tokens)</Label>
              <Input
                type="number"
                min={0}
                step={256}
                value={conductor.localThinking}
                onChange={(e) =>
                  setConductor((c) => ({ ...c, localThinking: parseInt(e.target.value) || 0 }))
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Past this they have to answer with what they have. 0 means no limit.
              </p>
            </div>
          </div>

          <div>
            <Label>Opening prompt — first turn ({"{topic}"} is replaced)</Label>
            <Textarea
              rows={2}
              value={conductor.openingPrompt}
              onChange={(e) => setConductor((c) => ({ ...c, openingPrompt: e.target.value }))}
            />
          </div>

          <div>
            <Label>Turn prompt — every turn after the first</Label>
            <Textarea
              rows={3}
              value={conductor.turnPrompt}
              onChange={(e) => setConductor((c) => ({ ...c, turnPrompt: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground mt-1">
              This is your main anti-repetition lever — demand novelty, reactions, escalation.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>Frequency penalty (0–2)</Label>
              <Input
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={conductor.frequencyPenalty}
                onChange={(e) =>
                  setConductor((c) => ({ ...c, frequencyPenalty: parseFloat(e.target.value) }))
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Discourages repeating the same phrasing. Local AI-vs-AI chats loop without a little penalty pressure.
              </p>
            </div>
            <div>
              <Label>Presence penalty (0–2)</Label>
              <Input
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={conductor.presencePenalty}
                onChange={(e) =>
                  setConductor((c) => ({ ...c, presencePenalty: parseFloat(e.target.value) }))
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Encourages new topics. Claude, GPT, Grok and OpenClaw ignore both penalties.
              </p>
            </div>
          </div>

          <div>
            <Label>Style rules — appended to every persona&apos;s system prompt</Label>
            <Textarea
              rows={2}
              value={conductor.styleSuffix}
              onChange={(e) => setConductor((c) => ({ ...c, styleSuffix: e.target.value }))}
            />
            <p className="text-xs text-muted-foreground mt-1">
              Leave empty to let each persona&apos;s own system prompt stand alone.
            </p>
          </div>

          <div className="flex gap-2">
            <Button onClick={saveConductor} className="flex-1">
              Save Prompt Lab
            </Button>
            <Button onClick={resetConductor} variant="outline">
              Reset to defaults
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
