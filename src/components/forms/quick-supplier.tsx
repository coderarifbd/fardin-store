"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createSupplierAction } from "@/actions/party";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createPartySchema,
  type CreatePartyInput,
} from "@/lib/validations/party";

export interface QuickSupplierCreated {
  id: string;
  name: string;
  phone: string | null;
}

export function QuickSupplier({
  onCreated,
}: {
  onCreated: (supplier: QuickSupplierCreated) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        title="নতুন সাপ্লায়ার যোগ করুন"
      >
        <Plus className="size-4" />
        <span className="hidden sm:inline">নতুন</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>নতুন সাপ্লায়ার যোগ করুন</DialogTitle>
            <DialogDescription>
              দ্রুত নতুন সাপ্লায়ার তৈরি করে নির্বাচন করুন।
            </DialogDescription>
          </DialogHeader>
          {open && (
            <QuickSupplierForm
              onSuccess={(s) => {
                setOpen(false);
                onCreated(s);
              }}
              onCancel={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function QuickSupplierForm({
  onSuccess,
  onCancel,
}: {
  onSuccess: (supplier: QuickSupplierCreated) => void;
  onCancel: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreatePartyInput>({
    resolver: zodResolver(createPartySchema),
    defaultValues: {
      name: "",
      phone: "",
      address: "",
      openingBalance: "0",
    },
  });

  const onSubmit = (values: CreatePartyInput) => {
    startTransition(async () => {
      const result = await createSupplierAction(values);
      if (result.error || !result.id) {
        toast.error(result.error ?? "সাপ্লায়ার তৈরি করা যায়নি");
        return;
      }
      toast.success("নতুন সাপ্লায়ার যোগ হয়েছে");
      onSuccess({
        id: result.id,
        name: values.name.trim(),
        phone: values.phone?.trim() || null,
      });
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="qs-name">নাম *</Label>
        <Input
          id="qs-name"
          placeholder="সাপ্লায়ারের নাম"
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="qs-phone">ফোন নম্বর (ঐচ্ছিক)</Label>
        <Input
          id="qs-phone"
          type="tel"
          inputMode="tel"
          placeholder="01XXXXXXXXX"
          disabled={isPending}
          {...register("phone")}
        />
        {errors.phone && (
          <p className="text-xs text-destructive">{errors.phone.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="qs-address">ঠিকানা (ঐচ্ছিক)</Label>
        <Input
          id="qs-address"
          placeholder="ঠিকানা"
          disabled={isPending}
          {...register("address")}
        />
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isPending}
        >
          বাতিল
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              সংরক্ষণ...
            </>
          ) : (
            "যোগ করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
