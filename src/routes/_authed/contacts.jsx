import { createFileRoute } from "@tanstack/react-router";
import PageHeader from "@/components/crm/PageHeader";
import CompaniesTab from "@/components/crm/contacts/CompaniesTab";
import ContactsTab from "@/components/crm/contacts/ContactsTab";
import SuppressionTab from "@/components/crm/contacts/SuppressionTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authed/contacts")({
  head: () => ({ meta: [{ title: "Contacts & Companies · Marketing CRM" }] }),
  component: ContactsPage,
});

function ContactsPage() {
  return (
    <div>
      <PageHeader title="Contacts & Companies" subtitle="Shared contacts keep a separate relationship with each brand." />
      <Tabs defaultValue="contacts">
        <TabsList>
          <TabsTrigger value="contacts">Contacts</TabsTrigger>
          <TabsTrigger value="companies">Companies</TabsTrigger>
          <TabsTrigger value="suppression">Suppression list</TabsTrigger>
        </TabsList>
        <TabsContent value="contacts" className="mt-4"><ContactsTab /></TabsContent>
        <TabsContent value="companies" className="mt-4"><CompaniesTab /></TabsContent>
        <TabsContent value="suppression" className="mt-4"><SuppressionTab /></TabsContent>
      </Tabs>
    </div>
  );
}