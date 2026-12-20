"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createUserAction, updateUserAction } from "@/actions/users";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import type { Role } from "@/generated/prisma/client";
import { ROLE_LABELS_BN } from "@/lib/navigation";
import type { UserListItem } from "@/lib/services/user";
import {
  createUserSchema,
  updateUserSchema,
  type CreateUserInput,
  type UpdateUserInput,
} from "@/lib/validations/user";

interface UserFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserListItem | null;
  currentUserId: string;
}

export function UserFormDialog({
  open,
  onOpenChange,
  user,
  currentUserId,
}: UserFormDialogProps) {
  const isEditing = Boolean(user);
  const isSelf = Boolean(user && user.id === currentUserId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? "ইউজার তথ্য সম্পাদনা" : "নতুন ইউজার যোগ করুন"}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? "ইউজারের নাম, ফোন নম্বর, রোল এবং স্ট্যাটাস পরিবর্তন করুন।"
              : "নতুন ইউজার তৈরি করতে প্রয়োজনীয় তথ্য পূরণ করুন।"}
          </DialogDescription>
        </DialogHeader>

        {open &&
          (isEditing && user ? (
            <EditUserForm
              key={user.id}
              user={user}
              isSelf={isSelf}
              onSuccess={() => onOpenChange(false)}
              onCancel={() => onOpenChange(false)}
            />
          ) : (
            <CreateUserForm
              onSuccess={() => onOpenChange(false)}
              onCancel={() => onOpenChange(false)}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}

function CreateUserForm({
  onSuccess,
  onCancel,
}: {
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, startTransition] = useTransition();

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      name: "",
      phone: "",
      password: "",
      role: "CASHIER",
      isActive: true,
    },
  });

  const onSubmit = (values: CreateUserInput) => {
    startTransition(async () => {
      const result = await createUserAction(values);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("নতুন ইউজার সফলভাবে তৈরি হয়েছে");
      reset();
      onSuccess();
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="create-name">নাম</Label>
        <Input
          id="create-name"
          placeholder="যেমন: রহিম উদ্দিন"
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="create-phone">ফোন নম্বর</Label>
        <Input
          id="create-phone"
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
        <Label htmlFor="create-password">পাসওয়ার্ড</Label>
        <div className="relative">
          <Input
            id="create-password"
            type={showPassword ? "text" : "password"}
            placeholder="কমপক্ষে ৬ অক্ষর"
            disabled={isPending}
            className="pr-10"
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={isPending}
            aria-label={showPassword ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
          >
            {showPassword ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        </div>
        {errors.password && (
          <p className="text-xs text-destructive">{errors.password.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="create-role">রোল</Label>
        <Controller
          control={control}
          name="role"
          render={({ field }) => (
            <Select
              value={field.value}
              onValueChange={(val) => {
                if (val) field.onChange(val as Role);
              }}
              disabled={isPending}
            >
              <SelectTrigger id="create-role" className="w-full">
                <span>{ROLE_LABELS_BN[field.value]}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OWNER">মালিক (OWNER)</SelectItem>
                <SelectItem value="MANAGER">ম্যানেজার (MANAGER)</SelectItem>
                <SelectItem value="CASHIER">ক্যাশিয়ার (CASHIER)</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
        {errors.role && (
          <p className="text-xs text-destructive">{errors.role.message}</p>
        )}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <input
          id="create-active"
          type="checkbox"
          className="size-4 rounded border-input accent-primary"
          disabled={isPending}
          {...register("isActive")}
        />
        <Label htmlFor="create-active" className="cursor-pointer font-normal">
          সক্রিয় অ্যাকাউন্ট (Active)
        </Label>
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
              সংরক্ষণ হচ্ছে...
            </>
          ) : (
            "তৈরি করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

function EditUserForm({
  user,
  isSelf,
  onSuccess,
  onCancel,
}: {
  user: UserListItem;
  isSelf: boolean;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdateUserInput>({
    resolver: zodResolver(updateUserSchema),
    defaultValues: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      isActive: user.isActive,
    },
  });

  const onSubmit = (values: UpdateUserInput) => {
    startTransition(async () => {
      const result = await updateUserAction(values);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("ইউজারের তথ্য সফলভাবে আপডেট হয়েছে");
      onSuccess();
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <input type="hidden" {...register("id")} />

      <div className="space-y-1.5">
        <Label htmlFor="edit-name">নাম</Label>
        <Input
          id="edit-name"
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-phone">ফোন নম্বর</Label>
        <Input
          id="edit-phone"
          type="tel"
          inputMode="tel"
          disabled={isPending}
          {...register("phone")}
        />
        {errors.phone && (
          <p className="text-xs text-destructive">{errors.phone.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-role">রোল</Label>
        <Controller
          control={control}
          name="role"
          render={({ field }) => (
            <Select
              value={field.value}
              onValueChange={(val) => {
                if (val) field.onChange(val as Role);
              }}
              disabled={isPending || isSelf}
            >
              <SelectTrigger id="edit-role" className="w-full">
                <span>{ROLE_LABELS_BN[field.value]}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OWNER">মালিক (OWNER)</SelectItem>
                <SelectItem value="MANAGER">ম্যানেজার (MANAGER)</SelectItem>
                <SelectItem value="CASHIER">ক্যাশিয়ার (CASHIER)</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
        {isSelf && (
          <p className="text-xs text-muted-foreground">
            নিজের মালিক রোল পরিবর্তন বা অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না।
          </p>
        )}
        {errors.role && (
          <p className="text-xs text-destructive">{errors.role.message}</p>
        )}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <input
          id="edit-active"
          type="checkbox"
          className="size-4 rounded border-input accent-primary"
          disabled={isPending || isSelf}
          {...register("isActive")}
        />
        <Label htmlFor="edit-active" className="cursor-pointer font-normal">
          সক্রিয় অ্যাকাউন্ট (Active)
        </Label>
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
              আপডেট হচ্ছে...
            </>
          ) : (
            "সংরক্ষণ করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
