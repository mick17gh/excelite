"use client";

import Link from "next/link";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Organization management moved to the platform console. */
export function PlatformAdminTab() {
  return (
    <Card className="rounded-xl">
      <CardHeader>
        <CardTitle className="text-base">Platform console</CardTitle>
        <CardDescription>
          Create organizations, change plans and limits, suspend clients, manage store links and custom
          domains, and switch between organizations.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href="/platform">
            <Building2 className="mr-2 h-4 w-4" aria-hidden />
            Open platform console
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
