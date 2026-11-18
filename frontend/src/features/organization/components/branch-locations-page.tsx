'use client';

/* Moved from gebeya/src/app/admin/branch/locations/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Badge } from '@/shared/shadcn/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/shadcn/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/shadcn/alert-dialog';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { PlusCircle } from 'lucide-react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
export default function LocationsPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('organization.branchLocationsPage');
  useRequirePermission('branch');
  const { toast } = useToast();
  const [locations, setLocations] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [contactInfo, setContactInfo] = useState('');

  const fetchLocations = useCallback(async () => {
    try {
      const res = await bffFetch('/api/branches/locations');
      if (res.ok) setLocations(await res.json());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  const handleSave = async () => {
    setLoading(true);
    try {
      const method = editing ? 'PUT' : 'POST';
      const body = editing
        ? { id: editing.id, name, address, contactInfo }
        : { name, address, contactInfo };
      const res = await bffFetch('/api/branches/locations', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error);
      }
      toast({ title: editing ? t('locationUpdated') : t('locationCreated') });
      setDialogOpen(false);
      setEditing(null);
      setName('');
      setAddress('');
      setContactInfo('');
      fetchLocations();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await bffFetch(`/api/branches/locations?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('locationDeleted') });
      fetchLocations();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('locations')}</h2>
        <p className="text-muted-foreground">{t('manageStockLocationsUsed')}</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex justify-end mb-4">
            <Dialog
              open={dialogOpen}
              onOpenChange={(o) => {
                setDialogOpen(o);
                if (!o) {
                  setEditing(null);
                  setName('');
                  setAddress('');
                  setContactInfo('');
                }
              }}
            >
              <DialogTrigger asChild>
                <Button className="bg-orange-500 hover:bg-orange-600">
                  <PlusCircle className="mr-2 h-4 w-4" />
                  {t('addLocation')}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{editing ? t('editLocation') : t('addLocation')}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <Label>{t('name')}</Label>
                    <Input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t('locationName')}
                    />
                  </div>
                  <div>
                    <Label>{t('address')}</Label>
                    <Input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={t('address')}
                    />
                  </div>
                  <div>
                    <Label>{t('contact')}</Label>
                    <Input
                      value={contactInfo}
                      onChange={(e) => setContactInfo(e.target.value)}
                      placeholder={t('contactInfo')}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setDialogOpen(false)}>
                      {t('cancel')}
                    </Button>
                    <Button onClick={handleSave} disabled={loading || !name.trim()}>
                      {loading ? t('saving') : t('save')}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('name')}</TableHead>
                <TableHead>{t('address')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead>{t('contact')}</TableHead>
                <TableHead className="text-right">{t('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {locations.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-medium">{l.name}</TableCell>
                  <TableCell>{l.address || l.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{codeLabel(l.status)}</Badge>
                  </TableCell>
                  <TableCell>{l.contactInfo || '-'}</TableCell>
                  <TableCell className="text-right space-x-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditing(l);
                        setName(l.name);
                        setAddress(l.address || '');
                        setContactInfo(l.contactInfo || '');
                        setDialogOpen(true);
                      }}
                    >
                      {t('edit')}
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button size="sm" variant="destructive">
                          {t('delete')}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t('delete2', { name: l.name })}</AlertDialogTitle>
                          <AlertDialogDescription>
                            {t('thisWillPermanentlyDelete')}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                          <AlertDialogAction onClick={() => handleDelete(l.id)}>
                            {t('delete')}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))}
              {locations.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                    {t('noLocationsFound')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
