import { CreateOrganizationForm } from "@/components/platform/create-organization-form";

export default function NewOrganizationPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">New organization</h1>
        <p className="text-sm text-muted-foreground">
          Creates the business, its first branch, and an owner (Admin) account. The owner gets an
          email to set their password.
        </p>
      </div>
      <CreateOrganizationForm />
    </div>
  );
}
