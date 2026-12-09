"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import type { ProductIngredient } from "@/lib/types/database";
import { cn } from "@/lib/utils";
import { Check, FlaskConical, Pencil, Plus, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useMemo, useState } from "react";

export function IngredientsManager({
  companyId,
  organizationId,
  initialIngredients,
  canEdit,
}: {
  companyId: string;
  organizationId: string;
  initialIngredients: ProductIngredient[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ProductIngredient[]>(initialIngredients);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [concentration, setConcentration] = useState("");
  const [notes, setNotes] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.concentration || "").toLowerCase().includes(q) ||
        (r.notes || "").toLowerCase().includes(q),
    );
  }, [rows, search]);

  function startEdit(row: ProductIngredient) {
    setEditingId(row.id);
    setName(row.name);
    setConcentration(row.concentration || "");
    setNotes(row.notes || "");
    setError(null);
  }

  function resetForm() {
    setEditingId(null);
    setName("");
    setConcentration("");
    setNotes("");
    setError(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Ingredient name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      if (editingId) {
        const { data, error: err } = await supabase
          .from("product_ingredients")
          .update({
            name: trimmed,
            concentration: concentration.trim() || null,
            notes: notes.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingId)
          .select("*")
          .single();
        if (err) throw new Error(err.message);
        setRows((prev) =>
          prev.map((r) => (r.id === editingId ? (data as ProductIngredient) : r)),
        );
      } else {
        const { data, error: err } = await supabase
          .from("product_ingredients")
          .insert({
            organization_id: organizationId,
            company_id: companyId,
            name: trimmed,
            concentration: concentration.trim() || null,
            notes: notes.trim() || null,
            is_active: true,
          })
          .select("*")
          .single();
        if (err) throw new Error(err.message);
        setRows((prev) =>
          [...(prev || []), data as ProductIngredient].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );
      }
      resetForm();
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save ingredient.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row: ProductIngredient) {
    const supabase = createClient();
    const next = !row.is_active;
    const { error: err } = await supabase
      .from("product_ingredients")
      .update({ is_active: next, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (err) {
      setError(err.message);
      return;
    }
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, is_active: next } : r)),
    );
  }

  return (
    <div className="space-y-6">
      {canEdit ? (
        <form onSubmit={onSubmit} className="panel space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-[family-name:var(--font-display)] text-lg font-semibold">
              <FlaskConical className="h-4 w-4 text-[var(--brand)]" />
              {editingId ? "Edit active ingredient" : "Add active ingredient"}
            </h2>
            {editingId ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetForm}
              >
                <X className="mr-1 h-3.5 w-3.5" />
                Cancel edit
              </Button>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <Label>Ingredient / Technical Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Imidacloprid, Emamectin Benzoate"
                required
              />
            </div>
            <div className="sm:col-span-3">
              <Label>Strength / Formulation (optional)</Label>
              <Input
                value={concentration}
                onChange={(e) => setConcentration(e.target.value)}
                placeholder="e.g. 20% SL, 1.9% EC"
              />
            </div>
            <div className="sm:col-span-4">
              <Label>Notes (optional)</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Systemic insecticide for sucking pests"
              />
            </div>
          </div>

          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <Button type="submit" loading={saving}>
            <Plus className="mr-1.5 h-4 w-4" />
            {editingId ? "Update ingredient" : "Add ingredient"}
          </Button>
        </form>
      ) : null}

      <div className="table-shell">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div>
            <p className="font-[family-name:var(--font-display)] text-lg font-semibold">
              Ingredients master ({filtered.length})
            </p>
            <p className="text-xs text-[var(--muted)]">
              Select one or multiple ingredients when adding products, then
              search by ingredient in Products, Sales, and POS.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ingredients..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Ingredient</th>
                <th>Strength</th>
                <th>Notes</th>
                <th>Status</th>
                {canEdit ? <th className="text-right">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((row) => (
                  <tr key={row.id}>
                    <td className="font-medium">{row.name}</td>
                    <td className="text-[var(--muted)]">
                      {row.concentration || "—"}
                    </td>
                    <td className="text-[var(--muted)]">{row.notes || "—"}</td>
                    <td>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
                          row.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-500",
                        )}
                      >
                        {row.is_active ? (
                          <>
                            <Check className="h-3 w-3" /> Active
                          </>
                        ) : (
                          "Inactive"
                        )}
                      </span>
                    </td>
                    {canEdit ? (
                      <td className="text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(row)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs font-medium hover:bg-[var(--surface-2)]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleActive(row)}
                            className="rounded-md border border-[var(--border)] px-2 py-1 text-xs font-medium text-[var(--muted)] hover:bg-[var(--surface-2)]"
                          >
                            {row.is_active ? "Disable" : "Enable"}
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={canEdit ? 5 : 4}
                    className="py-10 text-center text-sm text-[var(--muted)]"
                  >
                    No ingredients added yet. Add your first active ingredient
                    above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
