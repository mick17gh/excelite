"use client";

import { useState, useEffect, useTransition } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { ContentCard } from "@/components/dashboard/content-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  User,
  Bell,
  Shield,
  Palette,
  Building2,
  Key,
  Save,
  Loader2,
  Calculator,
  ScanBarcode,
  Store,
  BadgePercent,
} from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import {
  updateProfile,
  updateNotificationPreferences,
  type NotificationPreferences,
  type SettingsBootstrapBranch,
  type SettingsBootstrapUser,
} from "@/lib/actions/settings";
import {
  getBranchTaxRate,
  updateBranchTaxSettings,
} from "@/lib/actions/tax";
import {
  BranchDiscountSection,
  branchDiscountError,
  type BranchDiscountFormValue,
} from "@/components/settings/branch-discount-section";
import { ChangePasswordCard } from "@/components/account/change-password-card";
import { ChangePinCard } from "@/components/account/change-pin-card";
import { ActiveSessionsCard } from "@/components/settings/active-sessions-card";
import type { Role, SubscriptionTier } from "@/lib/generated/prisma/client";
import { usePermissions } from "@/contexts/permissions-context";
import {
  dashboardPrimaryButtonClass,
  dashboardSectionCardClass,
  dashboardTabListClass,
  roleBadgeClass,
} from "@/components/dashboard/dashboard-theme";
import { cn } from "@/lib/utils";

function TabPanelSkeleton() {
  return (
    <div className="flex h-40 items-center justify-center rounded-xl border border-dashed">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

const PosPoliciesSettingsPanel = dynamic(
  () =>
    import("./pos-policies-settings-panel").then(
      (module) => module.PosPoliciesSettingsPanel,
    ),
  { loading: () => <TabPanelSkeleton /> },
);

const OrganizationSettingsPanel = dynamic(
  () =>
    import("./organization-settings-panel").then((module) => module.OrganizationSettingsPanel),
  { loading: () => <TabPanelSkeleton /> },
);

const RolePermissionsTab = dynamic(
  () => import("./role-permissions-tab").then((module) => module.RolePermissionsTab),
  { loading: () => <TabPanelSkeleton /> },
);

const PlatformAdminTab = dynamic(
  () => import("./platform-admin-tab").then((module) => module.PlatformAdminTab),
  { loading: () => <TabPanelSkeleton /> },
);

const DataManagementTab = dynamic(
  () => import("./data-management-tab").then((module) => module.DataManagementTab),
  { loading: () => <TabPanelSkeleton /> },
);

const KitchenStationsTab = dynamic(
  () => import("./kitchen-stations-tab").then((module) => module.KitchenStationsTab),
  { loading: () => <TabPanelSkeleton /> },
);

const JobRolesTab = dynamic(
  () => import("./job-roles-tab").then((module) => module.JobRolesTab),
  { loading: () => <TabPanelSkeleton /> },
);

const SubscriptionTab = dynamic(
  () => import("./subscription-tab").then((module) => module.SubscriptionTab),
  { loading: () => <TabPanelSkeleton /> },
);

const OnlineStoreTab = dynamic(
  () => import("./online-store-tab").then((module) => module.OnlineStoreTab),
  { loading: () => <TabPanelSkeleton /> },
);

const DineInTablesTab = dynamic(
  () => import("./dine-in-tables-tab").then((module) => module.DineInTablesTab),
  { loading: () => <TabPanelSkeleton /> },
);

interface SettingsContentProps {
  initialUser: SettingsBootstrapUser | null;
  initialBranches: SettingsBootstrapBranch[];
  initialOrganizationTier: SubscriptionTier;
  initialStorefrontPlatformEnabled?: boolean;
}

export function SettingsContent({
  initialUser,
  initialBranches,
  initialOrganizationTier,
  initialStorefrontPlatformEnabled = false,
}: SettingsContentProps) {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get("tab") || "profile");
  const { theme, setTheme } = useTheme();
  const [isPending, startTransition] = useTransition();
  const { hasPermission } = usePermissions();
  const canPurgeData = hasPermission("transactions:purge");
  const canManagePlatform = hasPermission("subscriptions:manage");
  const canViewOrganization = hasPermission("organization:view");
  const canViewSubscription = false; // ServGo lite — no subscription tiers
  const canEditStaff = false; // ServGo lite — no staff module

  const [user, setUser] = useState<SettingsBootstrapUser | null>(initialUser);
  const canManageTeamPermissions =
    hasPermission("users:edit") || user?.role === "SUPER_ADMIN" || user?.role === "ADMIN";

  const organizationTier = initialOrganizationTier;
  const storefrontPlatformEnabled = initialStorefrontPlatformEnabled;

  const [profileForm, setProfileForm] = useState({
    name: initialUser?.name ?? "",
    email: initialUser?.email ?? "",
    phoneNumber: initialUser?.phoneNumber ?? "",
  });
  
  // Notification preferences
  const [notifications, setNotifications] = useState<NotificationPreferences>({
    emailNotifications: true,
    criticalAlerts: true,
    dailyDigest: true,
    weeklyReports: true,
    lowStockAlerts: true,
    staffShortageAlerts: true,
  });

  const branches = initialBranches;
  const [selectedBranch, setSelectedBranch] = useState<string>(
    initialBranches[0]?.id ?? "",
  );
  const [taxLoadedForBranch, setTaxLoadedForBranch] = useState<string | null>(null);
  const [taxSettings, setTaxSettings] = useState({
    taxRate: 12.5,
    taxName: "VAT",
    taxEnabled: true,
    taxInclusive: false,
    showTaxOnReceipt: true,
    taxNumber: "",
    showTaxNumberOnReceipt: false,
  });
  const [autoDiscount, setAutoDiscount] = useState<BranchDiscountFormValue>({
    enabled: false,
    mode: "PERCENT",
    value: 0,
    name: "Discount",
  });
  const [storefrontDiscount, setStorefrontDiscount] = useState<BranchDiscountFormValue>({
    enabled: false,
    mode: "PERCENT",
    value: 0,
    name: "Online discount",
  });

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  useEffect(() => {
    if (activeTab !== "tax" || !selectedBranch) return;
    if (taxLoadedForBranch === selectedBranch) return;

    let cancelled = false;

    void getBranchTaxRate(selectedBranch).then((settings) => {
      if (cancelled) return;
      setTaxSettings({
        taxRate: settings.rate,
        taxName: settings.name,
        taxEnabled: settings.enabled,
        taxInclusive: settings.inclusive,
        showTaxOnReceipt: settings.showTaxOnReceipt,
        taxNumber: settings.taxNumber ?? "",
        showTaxNumberOnReceipt: settings.showTaxNumberOnReceipt,
      });
      setAutoDiscount({
        enabled: settings.autoDiscountEnabled,
        mode: settings.autoDiscountMode,
        value: settings.autoDiscountValue,
        name: settings.autoDiscountName,
      });
      setStorefrontDiscount({
        enabled: settings.storefrontDiscountEnabled,
        mode: settings.storefrontDiscountMode,
        value: settings.storefrontDiscountValue,
        name: settings.storefrontDiscountName,
      });
      setTaxLoadedForBranch(selectedBranch);
    }).catch((error) => {
      console.error("Failed to load tax settings:", error);
    });

    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedBranch, taxLoadedForBranch]);

  const handleSaveProfile = () => {
    startTransition(async () => {
      const result = await updateProfile({
        name: profileForm.name,
        email: profileForm.email,
        phoneNumber: profileForm.phoneNumber || undefined,
      });
      
      if (result.success) {
        toast.success("Profile updated successfully");
        // Update local state
        if (user) {
          setUser({ ...user, ...profileForm });
        }
      } else {
        toast.error(result.error || "Failed to update profile");
      }
    });
  };

  const handleSaveNotifications = () => {
    startTransition(async () => {
      const result = await updateNotificationPreferences(notifications);
      
      if (result.success) {
        toast.success("Notification preferences saved");
      } else {
        toast.error(result.error || "Failed to save preferences");
      }
    });
  };

  const handleSaveTaxSettings = () => {
    if (!selectedBranch) {
      toast.error("Please select a branch");
      return;
    }

    const discountError =
      branchDiscountError(autoDiscount) ??
      (storefrontPlatformEnabled ? branchDiscountError(storefrontDiscount) : null);
    if (discountError) {
      toast.error(discountError);
      return;
    }

    startTransition(async () => {
      const result = await updateBranchTaxSettings(selectedBranch, {
        ...taxSettings,
        autoDiscountEnabled: autoDiscount.enabled,
        autoDiscountMode: autoDiscount.mode,
        autoDiscountValue: autoDiscount.value,
        autoDiscountName: autoDiscount.name,
        ...(storefrontPlatformEnabled && {
          storefrontDiscountEnabled: storefrontDiscount.enabled,
          storefrontDiscountMode: storefrontDiscount.mode,
          storefrontDiscountValue: storefrontDiscount.value,
          storefrontDiscountName: storefrontDiscount.name,
        }),
      });

      if (result.success) {
        if (result.data) {
          setAutoDiscount((prev) => ({ ...prev, name: result.data.autoDiscountName }));
          setStorefrontDiscount((prev) => ({ ...prev, name: result.data.storefrontDiscountName }));
        }
        toast.success("Tax and discount settings updated");
      } else {
        toast.error(result.error || "Failed to update tax settings");
      }
    });
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const getRoleBadgeColor = (role: string) => roleBadgeClass(role);

  const formatRole = (role: string) => {
    return role.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
  };

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
      <TabsList className={cn(dashboardTabListClass, "mb-6 h-11 flex-wrap w-full sm:w-auto inline-flex")}>
        <TabsTrigger value="profile" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
          <User className="mr-1.5 h-4 w-4" />
          Profile
        </TabsTrigger>
        <TabsTrigger value="security" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
          <Shield className="mr-1.5 h-4 w-4" />
          Security
        </TabsTrigger>
        <TabsTrigger value="tax" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
          <Calculator className="mr-1.5 h-4 w-4" />
          Tax
        </TabsTrigger>
        {canViewOrganization && (
          <TabsTrigger value="organization" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
            <Building2 className="mr-1.5 h-4 w-4" />
            Business
          </TabsTrigger>
        )}
        {canViewOrganization && (
          <TabsTrigger value="pos-policies" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
            <ScanBarcode className="mr-1.5 h-4 w-4" />
            POS Policies
          </TabsTrigger>
        )}
        {canViewOrganization && storefrontPlatformEnabled && (
          <TabsTrigger value="online-store" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
            <Store className="mr-1.5 h-4 w-4" />
            Online Store
          </TabsTrigger>
        )}
        {canManageTeamPermissions && (
          <TabsTrigger value="role-permissions" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
            <Key className="mr-1.5 h-4 w-4" />
            Team Permissions
          </TabsTrigger>
        )}
        {canManagePlatform && (
          <TabsTrigger value="platform-admin" className="rounded-lg px-3 text-sm data-[state=active]:bg-[#0066FF] data-[state=active]:text-white">
            <Shield className="mr-1.5 h-4 w-4" />
            Platform Admin
          </TabsTrigger>
        )}
      </TabsList>

      <TabsContent value="profile">
        <div className="space-y-4">
          <ContentCard padding="none">
            <div className="px-4 py-3 border-b border-border/60 bg-muted/20">
              <h3 className="text-base font-semibold text-[#001F5C]">Profile Information</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Update your personal information</p>
            </div>
            <CardContent className="px-4 pb-4 pt-4 space-y-4">
              <div className="flex items-center gap-4">
                <Avatar className="h-16 w-16 ring-2 ring-[#0066FF]/25">
                  <AvatarImage src={user?.image || ""} />
                  <AvatarFallback className="bg-[#0066FF]/10 text-[#0052CC] text-lg">
                    {user ? getInitials(user.name) : "?"}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-medium">{user?.name}</p>
                  <p className="text-xs text-muted-foreground">{user?.email}</p>
                </div>
              </div>

              <Separator />

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="text-xs">Full Name</Label>
                  <Input
                    id="name"
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                    className="h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs">Phone Number</Label>
                  <Input
                    id="phone"
                    type="tel"
                    value={profileForm.phoneNumber}
                    onChange={(e) => setProfileForm({ ...profileForm, phoneNumber: e.target.value })}
                    className="h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Role</Label>
                  <div className="flex items-center gap-2 h-10">
                    <Badge variant="outline" className={getRoleBadgeColor(user?.role || "")}>
                      {formatRole(user?.role || "")}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <Button className={dashboardPrimaryButtonClass} onClick={handleSaveProfile} disabled={isPending}>
                  {isPending ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 h-4 w-4" />
                  )}
                  Save Changes
                </Button>
              </div>
            </CardContent>
          </ContentCard>

          <ContentCard padding="none">
            <div className="px-4 py-3 border-b border-border/60 bg-muted/20 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#0052CC]" />
              <h3 className="text-base font-semibold text-[#001F5C]">Branch Assignment</h3>
            </div>
            <CardContent className="px-4 pb-4 pt-4">
              <div className="flex items-center gap-2">
                <Badge variant="secondary">
                  {user?.branchName || "All Branches"}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {user?.role === "SUPER_ADMIN" || user?.role === "ADMIN" || user?.role === "EXECUTIVE" || user?.role === "OPERATIONS_MANAGER" || user?.role === "AUDITOR"
                    ? "You have access to all branches"
                    : `Assigned to ${user?.branchName}`}
                </span>
              </div>
            </CardContent>
          </ContentCard>
        </div>
      </TabsContent>

      <TabsContent value="notifications">
        <Card className="chart-card rounded-xl">
          <CardHeader className="py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Bell className="h-4 w-4" />
              Notification Preferences
            </CardTitle>
            <CardDescription className="text-xs">
              Choose how you want to receive notifications
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-3">
            {[
              { key: "emailNotifications", label: "Email Notifications", desc: "Receive alert summaries via email" },
              { key: "criticalAlerts", label: "Critical Alerts", desc: "Immediate notifications for critical issues" },
              { key: "dailyDigest", label: "Daily Digest", desc: "Daily summary of all branch activities" },
              { key: "weeklyReports", label: "Weekly Reports", desc: "Automated weekly performance reports" },
              { key: "lowStockAlerts", label: "Low Stock Alerts", desc: "Notifications when inventory is low" },
              { key: "staffShortageAlerts", label: "Staff Shortage Alerts", desc: "Notifications for understaffed shifts" },
            ].map((item, index) => (
              <div key={item.key}>
                {index > 0 && <Separator className="my-3" />}
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">{item.label}</Label>
                    <p className="text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                  <Switch
                    checked={notifications[item.key as keyof NotificationPreferences]}
                    onCheckedChange={(checked) =>
                      setNotifications({ ...notifications, [item.key]: checked })
                    }
                  />
                </div>
              </div>
            ))}

            <div className="flex justify-end pt-2">
              <Button className={dashboardPrimaryButtonClass} onClick={handleSaveNotifications} disabled={isPending}>
                {isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save Preferences
              </Button>
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="security">
        <div className="space-y-4">
          <ChangePasswordCard />
          <ChangePinCard />
          <ActiveSessionsCard />
        </div>
      </TabsContent>

      <TabsContent value="appearance">
        <Card className="chart-card rounded-xl">
          <CardHeader className="py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Palette className="h-4 w-4" />
              Appearance Settings
            </CardTitle>
            <CardDescription className="text-xs">
              Customize how ServGo looks on your device
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm">Dark Mode</Label>
                <p className="text-xs text-muted-foreground">
                  Toggle between light and dark themes
                </p>
              </div>
              <Switch
                checked={theme === "dark"}
                onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
              />
            </div>

            <Separator />

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm">System Theme</Label>
                <p className="text-xs text-muted-foreground">
                  Follow your system&apos;s theme preference
                </p>
              </div>
              <Switch
                checked={theme === "system"}
                onCheckedChange={(checked) => setTheme(checked ? "system" : "light")}
              />
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="tax">
        <ContentCard>
          <CardHeader className="py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Calculator className="h-4 w-4" />
              Tax Configuration
            </CardTitle>
            <CardDescription className="text-xs">
              Configure tax settings for each branch
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="branch-select" className="text-xs">Select Branch</Label>
              <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select a branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name} ({branch.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tax-name" className="text-xs">Tax Name</Label>
                <Input
                  id="tax-name"
                  value={taxSettings.taxName}
                  onChange={(e) => setTaxSettings({ ...taxSettings, taxName: e.target.value })}
                  placeholder="e.g., VAT, GST, Sales Tax"
                  className="h-9"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-rate" className="text-xs">Tax Rate (%)</Label>
                <Input
                  id="tax-rate"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={taxSettings.taxRate}
                  onChange={(e) => setTaxSettings({ ...taxSettings, taxRate: parseFloat(e.target.value) || 0 })}
                  className="h-9"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Tax pricing</Label>
              <Select
                value={taxSettings.taxInclusive ? "inclusive" : "exclusive"}
                onValueChange={(v) =>
                  setTaxSettings({ ...taxSettings, taxInclusive: v === "inclusive" })
                }
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="exclusive">
                    Exclusive — tax added at checkout
                  </SelectItem>
                  <SelectItem value="inclusive">
                    Inclusive — tax included in menu prices
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Menu prices are always what the customer sees. Exclusive adds tax on top;
                inclusive embeds tax in that price.
              </p>
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm">Enable Tax</Label>
                <p className="text-xs text-muted-foreground">
                  Apply tax to all transactions in this branch
                </p>
              </div>
              <Switch
                checked={taxSettings.taxEnabled}
                onCheckedChange={(checked) => setTaxSettings({ ...taxSettings, taxEnabled: checked })}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm">Show tax on receipt</Label>
                <p className="text-xs text-muted-foreground">
                  When off, receipts show menu prices only (no subtotal or tax lines). Recommended for
                  inclusive pricing when you do not want customers to see the tax split.
                </p>
              </div>
              <Switch
                checked={taxSettings.showTaxOnReceipt}
                onCheckedChange={(checked) =>
                  setTaxSettings({ ...taxSettings, showTaxOnReceipt: checked })
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tax-number" className="text-xs">Tax number (TIN / VAT ID)</Label>
              <Input
                id="tax-number"
                value={taxSettings.taxNumber}
                onChange={(e) => {
                  const next = e.target.value;
                  setTaxSettings({
                    ...taxSettings,
                    taxNumber: next,
                    showTaxNumberOnReceipt: next.trim()
                      ? taxSettings.showTaxNumberOnReceipt
                      : false,
                  });
                }}
                placeholder="e.g. C0001234567"
                className="h-10 rounded-xl"
              />
              <p className="text-xs text-muted-foreground">
                Optional. Shown on receipts only when the toggle below is on.
              </p>
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-sm">Show tax number on receipt</Label>
                <p className="text-xs text-muted-foreground">
                  Print TIN / VAT ID under the branch name on on-screen and printed receipts. Off by default.
                </p>
              </div>
              <Switch
                checked={taxSettings.showTaxNumberOnReceipt}
                disabled={!taxSettings.taxNumber.trim()}
                onCheckedChange={(checked) =>
                  setTaxSettings({ ...taxSettings, showTaxNumberOnReceipt: checked })
                }
              />
            </div>

            <div className="bg-muted/50 rounded-lg p-3 space-y-2">
              <p className="text-xs font-medium">Preview (GHS 100 menu item)</p>
              {taxSettings.taxEnabled ? (
                taxSettings.taxInclusive ? (
                  <p className="text-xs text-muted-foreground">
                    Customer pays <strong>GHS 100.00</strong> — net{" "}
                    {(100 / (1 + taxSettings.taxRate / 100)).toFixed(2)}, {taxSettings.taxName}{" "}
                    {(100 - 100 / (1 + taxSettings.taxRate / 100)).toFixed(2)} (included)
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Customer pays <strong>GHS {(100 * (1 + taxSettings.taxRate / 100)).toFixed(2)}</strong>{" "}
                    — subtotal GHS 100.00 + {taxSettings.taxName} GHS{" "}
                    {(100 * (taxSettings.taxRate / 100)).toFixed(2)}
                  </p>
                )
              ) : (
                <p className="text-xs text-muted-foreground">Tax is disabled for this branch</p>
              )}
            </div>

            <div className="flex justify-end">
                <Button className={dashboardPrimaryButtonClass} onClick={handleSaveTaxSettings} disabled={isPending || !selectedBranch}>
                {isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save Tax Settings
              </Button>
            </div>
          </CardContent>
        </ContentCard>

        <ContentCard className="mt-4">
          <CardHeader className="py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <BadgePercent className="h-4 w-4" />
              Automatic discount
            </CardTitle>
            <CardDescription className="text-xs">
              Taken off every order at the selected branch before tax and delivery. Nobody has to
              enter it; POS, dashboard and call-center orders apply it automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-4">
            <BranchDiscountSection
              idPrefix="auto-discount"
              title="Counter discount"
              description="POS, dashboard, call-center, WhatsApp and walk-in orders."
              namePlaceholder="Discount"
              value={autoDiscount}
              onChange={setAutoDiscount}
            />

            {storefrontPlatformEnabled && (
              <>
                <Separator />
                <BranchDiscountSection
                  idPrefix="storefront-discount"
                  title="Online store discount"
                  description="Applies to online store orders instead of the counter discount."
                  namePlaceholder="Online discount"
                  value={storefrontDiscount}
                  onChange={setStorefrontDiscount}
                />
              </>
            )}

            <div className="flex justify-end">
              <Button className={dashboardPrimaryButtonClass} onClick={handleSaveTaxSettings} disabled={isPending || !selectedBranch}>
                {isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save Discount Settings
              </Button>
            </div>
          </CardContent>
        </ContentCard>
      </TabsContent>

      {canViewOrganization && (
        <TabsContent value="pos-policies">
          {activeTab === "pos-policies" && user?.organizationId ? (
            <PosPoliciesSettingsPanel organizationId={user.organizationId} />
          ) : null}
        </TabsContent>
      )}

      {canViewOrganization && (
        <TabsContent value="organization">
          {activeTab === "organization" && user?.organizationId ? (
            <OrganizationSettingsPanel organizationId={user.organizationId} />
          ) : null}
        </TabsContent>
      )}

      <TabsContent value="dine-in-tables">
        {activeTab === "dine-in-tables" && user?.organizationId ? (
          <DineInTablesTab organizationId={user.organizationId} tier={organizationTier} />
        ) : activeTab === "dine-in-tables" ? (
          <Card className="chart-card rounded-xl">
            <CardContent className="px-4 py-6 text-sm text-muted-foreground">
              Organization context is required.
            </CardContent>
          </Card>
        ) : null}
      </TabsContent>

      <TabsContent value="kitchen">
        {activeTab === "kitchen" ? <KitchenStationsTab /> : null}
      </TabsContent>

      {canEditStaff && (
        <TabsContent value="job-roles">
          {activeTab === "job-roles" ? <JobRolesTab /> : null}
        </TabsContent>
      )}

      {canViewSubscription && (
        <TabsContent value="subscription">
          {activeTab === "subscription" ? <SubscriptionTab /> : null}
        </TabsContent>
      )}

      {storefrontPlatformEnabled && (
        <TabsContent value="online-store">
          {activeTab === "online-store" && user?.organizationId ? (
            <OnlineStoreTab organizationId={user.organizationId} tier={organizationTier} />
          ) : activeTab === "online-store" ? (
            <Card className="chart-card rounded-xl">
              <CardContent className="px-4 py-6 text-sm text-muted-foreground">
                Organization context is required to manage online store settings.
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      )}

      {canManageTeamPermissions && user && (
        <TabsContent value="role-permissions">
          {activeTab === "role-permissions" ? (
            <RolePermissionsTab actorRole={user.role as Role} />
          ) : null}
        </TabsContent>
      )}

      {canPurgeData && (
        <TabsContent value="data-management">
          {activeTab === "data-management" ? <DataManagementTab /> : null}
        </TabsContent>
      )}

      {canManagePlatform && (
        <TabsContent value="platform-admin">
          {activeTab === "platform-admin" ? <PlatformAdminTab /> : null}
        </TabsContent>
      )}
    </Tabs>
  );
}
